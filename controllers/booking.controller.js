const Booking = require('../models/booking');
const SeatLock = require('../models/seatLock');
const Showtime = require('../models/showtime');
const Room = require('../models/room');
const Ticket = require('../models/ticket');
const Payment = require('../models/payment');
const { sendSuccess, sendError } = require('../utils/response');
const { parsePagination, buildPagination } = require('../utils/query');
const { BOOKING_HOLD_MINUTES } = require('../config/booking');
const {
    normalizeSeatCodes,
    getBookableShowtime,
    calculateSubtotal,
    validatePromotion,
    releasePromotionUsage,
    recordPromotionUsage,
    closePendingBooking
} = require('../services/booking.service');

const PAYMENT_PROVIDERS = Booking.schema.path('paymentProvider').enumValues;

const canAccessBooking = (reqUser, bookingUserId) => {
    if (!reqUser || !bookingUserId) return false;
    return reqUser.role === 'admin' || bookingUserId.toString() === reqUser._id.toString();
};

const findReservedSeatCodes = async ({ showtimeId, seatCodes, ignoreBookingId = null }) => {
    const query = {
        showtime: showtimeId,
        seatCodes: { $in: seatCodes },
        $or: [
            { status: 'paid' },
            { status: 'pending_payment', expiresAt: { $gt: new Date() } }
        ]
    };

    if (ignoreBookingId) {
        query._id = { $ne: ignoreBookingId };
    }

    const [tickets, bookings] = await Promise.all([
        Ticket.find({
            showtime: showtimeId,
            seatCode: { $in: seatCodes },
            status: { $in: ['active', 'used'] }
        }).select('seatCode'),
        Booking.find(query).select('seatCodes')
    ]);

    const reservedCodes = new Set(tickets.map((ticket) => ticket.seatCode));
    bookings.forEach((booking) => {
        booking.seatCodes.forEach((seatCode) => {
            if (seatCodes.includes(seatCode)) {
                reservedCodes.add(seatCode);
            }
        });
    });

    return Array.from(reservedCodes);
};

// POST /bookings
exports.createBooking = async (req, res, next) => {
    try {
        const { showtimeId, promotionCode, paymentProvider } = req.body;
        const userId = req.user._id;
        const seatCodes = normalizeSeatCodes(req.body.seatCodes);

        if (paymentProvider && !PAYMENT_PROVIDERS.includes(paymentProvider)) {
            return sendError(res, 'Phương thức thanh toán không hợp lệ.', 400);
        }

        const { showtime, room } = await getBookableShowtime(showtimeId);

        const locks = await SeatLock.find({
            showtime: showtime._id,
            seatCode: { $in: seatCodes },
            user: userId,
            status: 'locked',
            expiresAt: { $gt: new Date() }
        });

        if (locks.length !== seatCodes.length) {
            return sendError(res, 'Một hoặc nhiều ghế chưa được giữ hoặc đã hết hạn. Vui lòng chọn lại ghế.', 400);
        }

        const reservedSeatCodes = await findReservedSeatCodes({ showtimeId: showtime._id, seatCodes });
        if (reservedSeatCodes.length > 0) {
            return sendError(res, `Ghế đã có người đặt: ${reservedSeatCodes.join(', ')}`, 409);
        }

        const subtotal = calculateSubtotal(showtime, room, seatCodes);
        const { discountAmount, promo } = await validatePromotion({
            promotionCode,
            userId,
            subtotal,
            showtime
        });

        const totalAmount = Math.max(subtotal - discountAmount, 0);
        const expiresAt = new Date(Date.now() + BOOKING_HOLD_MINUTES * 60 * 1000);

        const booking = await Booking.create({
            user: userId,
            showtime: showtime._id,
            seatCodes,
            subtotal,
            discountAmount,
            totalAmount,
            promotionCode: promo ? promo.code : undefined,
            paymentProvider,
            status: 'pending_payment',
            expiresAt
        });

        if (promo) {
            await recordPromotionUsage({ promo, booking, discountAmount });
        }

        // Ghế được giữ cho tới khi booking hết hạn thanh toán
        await SeatLock.updateMany(
            { _id: { $in: locks.map((lock) => lock._id) } },
            { expiresAt }
        );

        sendSuccess(res, {
            booking,
            bookingId: booking._id,
            bookingCode: booking.bookingCode,
            subtotal,
            discountAmount,
            totalAmount,
            status: booking.status,
            expiresAt: booking.expiresAt
        }, 'Booking created', 201);
    } catch (err) {
        next(err);
    }
};

// GET /bookings/:bookingId
exports.getBooking = async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.bookingId)
            .populate({
                path: 'showtime',
                populate: [
                    { path: 'movie', select: 'title posterUrl durationMinutes' },
                    { path: 'cinema', select: 'name city' },
                    { path: 'room', select: 'name screenType' }
                ]
            })
            .populate('user', 'fullName email phone');

        if (!booking) return sendError(res, 'Booking không tồn tại.', 404);
        if (!canAccessBooking(req.user, booking.user?._id || booking.user)) {
            return sendError(res, 'Bạn không có quyền xem booking này.', 403);
        }

        sendSuccess(res, { booking });
    } catch (err) {
        next(err);
    }
};

// GET /bookings/my
exports.getMyBookings = async (req, res, next) => {
    try {
        const { status } = req.query;
        const pagination = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });
        const query = { user: req.user._id };
        if (status) query.status = String(status);

        const [bookings, total] = await Promise.all([
            Booking.find(query)
                .populate({
                    path: 'showtime',
                    select: 'movie cinema room startTime',
                    populate: [
                        { path: 'movie', select: 'title posterUrl' },
                        { path: 'cinema', select: 'name' },
                        { path: 'room', select: 'name' }
                    ]
                })
                .sort({ createdAt: -1 })
                .skip(pagination.skip)
                .limit(pagination.limit),
            Booking.countDocuments(query)
        ]);

        sendSuccess(res, {
            bookings,
            pagination: buildPagination(pagination, total)
        });
    } catch (err) {
        next(err);
    }
};

// PATCH /bookings/:bookingId/promotion
exports.applyPromotion = async (req, res, next) => {
    try {
        const { promotionCode } = req.body;
        const booking = await Booking.findById(req.params.bookingId);

        if (!booking) return sendError(res, 'Booking không tồn tại.', 404);
        if (!canAccessBooking(req.user, booking.user)) {
            return sendError(res, 'Bạn không có quyền cập nhật booking này.', 403);
        }
        if (booking.status !== 'pending_payment') {
            return sendError(res, 'Chỉ có thể áp mã cho booking chưa thanh toán.', 422);
        }
        if (booking.expiresAt && booking.expiresAt <= new Date()) {
            await closePendingBooking(booking, 'expired');
            return sendError(res, 'Booking đã hết hạn thanh toán.', 422);
        }

        const showtime = await Showtime.findById(booking.showtime);
        const room = showtime ? await Room.findById(showtime.room) : null;
        if (!showtime || !room) {
            return sendError(res, 'Suất chiếu không tồn tại.', 404);
        }

        const subtotal = calculateSubtotal(showtime, room, booking.seatCodes);
        const normalizedCode = typeof promotionCode === 'string' ? promotionCode.trim().toUpperCase() : '';

        // Kiểm tra mã mới TRƯỚC khi gỡ mã cũ, để mã cũ không bị mất nếu mã mới sai
        let promoResult = { discountAmount: 0, promo: null };
        if (normalizedCode) {
            promoResult = await validatePromotion({
                promotionCode: normalizedCode,
                userId: booking.user,
                subtotal,
                showtime,
                ignoreBookingId: booking._id
            });
        }

        await releasePromotionUsage(booking);

        booking.subtotal = subtotal;
        booking.discountAmount = promoResult.discountAmount;
        booking.totalAmount = Math.max(subtotal - promoResult.discountAmount, 0);
        booking.promotionCode = promoResult.promo ? promoResult.promo.code : undefined;
        await booking.save();

        if (promoResult.promo) {
            await recordPromotionUsage({
                promo: promoResult.promo,
                booking,
                discountAmount: promoResult.discountAmount
            });
        }

        // Số tiền đã đổi -> hủy các giao dịch đang chờ được tạo với số tiền cũ
        await Payment.updateMany(
            { bookings: booking._id, status: 'pending' },
            { status: 'failed' }
        );

        sendSuccess(res, { booking }, normalizedCode ? 'Promotion applied' : 'Promotion removed');
    } catch (err) {
        next(err);
    }
};

// PATCH /bookings/:bookingId/cancel
exports.cancelBooking = async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.bookingId);
        if (!booking) return sendError(res, 'Booking không tồn tại.', 404);
        if (!canAccessBooking(req.user, booking.user)) {
            return sendError(res, 'Bạn không có quyền hủy booking này.', 403);
        }
        if (booking.status !== 'pending_payment') {
            return sendError(res, 'Chỉ có thể hủy booking chưa thanh toán.', 422);
        }

        const cancelled = await closePendingBooking(booking, 'cancelled');
        if (!cancelled) {
            return sendError(res, 'Booking vừa được cập nhật, vui lòng tải lại trang.', 409);
        }

        sendSuccess(res, { booking: cancelled }, 'Booking cancelled');
    } catch (err) {
        next(err);
    }
};
