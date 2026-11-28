const crypto = require('crypto');
const mongoose = require('mongoose');
const Payment = require('../models/payment');
const PaymentEvent = require('../models/paymentEvent');
const Booking = require('../models/booking');
const SeatLock = require('../models/seatLock');
const Ticket = require('../models/ticket');
const Room = require('../models/room');
const Showtime = require('../models/showtime');
const { sendSuccess, sendError } = require('../utils/response');
const { httpError, closePendingBooking } = require('../services/booking.service');

const PAYMENT_PROVIDERS = Payment.schema.path('provider').enumValues;
const GATEWAY_PROVIDERS = ['vnpay', 'momo', 'zalopay'];

const canAccessBooking = (reqUser, bookingUserId) => {
    if (!reqUser || !bookingUserId) return false;
    return reqUser.role === 'admin' || bookingUserId.toString() === reqUser._id.toString();
};

const canAccessPayment = (reqUser, payment) => {
    const bookings = payment.bookings || [];
    return bookings.length > 0 && bookings.every((booking) => canAccessBooking(reqUser, booking.user));
};

// Cổng thanh toán giả lập chỉ bật khi dev, hoặc khi đặt PAYMENT_MOCK_ENABLED=true
const isMockPaymentEnabled = () => {
    if (process.env.PAYMENT_MOCK_ENABLED === 'false') return false;
    if (process.env.PAYMENT_MOCK_ENABLED === 'true') return true;
    return process.env.NODE_ENV !== 'production';
};

const getFrontendBaseUrl = (req) => {
    if (process.env.FRONTEND_URL) {
        return process.env.FRONTEND_URL.replace(/\/$/, '');
    }

    const host = req.get('host') || '127.0.0.1:3000';
    const frontendHost = host.replace(/:3000$/, ':5173');
    return `${req.protocol}://${frontendHost}`;
};

const redirectToCheckout = (req, res, payment, paymentStatus) => {
    const frontendBaseUrl = getFrontendBaseUrl(req);
    const bookingIds = (payment.bookings || []).map((booking) => (booking._id || booking).toString());
    const params = new URLSearchParams({
        payment: paymentStatus,
        paymentId: payment._id.toString()
    });
    if (bookingIds.length > 1) {
        params.set('bookings', bookingIds.join(','));
    }
    return res.redirect(302, `${frontendBaseUrl}/checkout/${bookingIds[0]}?${params.toString()}`);
};

const findConflictingSeatCodes = async ({ booking }) => {
    const seatCodes = booking.seatCodes || [];
    const [tickets, bookings] = await Promise.all([
        Ticket.find({
            showtime: booking.showtime,
            seatCode: { $in: seatCodes },
            status: { $in: ['active', 'used'] },
            booking: { $ne: booking._id }
        }).select('seatCode'),
        Booking.find({
            _id: { $ne: booking._id },
            showtime: booking.showtime,
            seatCodes: { $in: seatCodes },
            $or: [
                { status: 'paid' },
                { status: 'pending_payment', expiresAt: { $gt: new Date() } }
            ]
        }).select('seatCodes')
    ]);

    const conflictingSeatCodes = new Set(tickets.map((ticket) => ticket.seatCode));
    bookings.forEach((existingBooking) => {
        existingBooking.seatCodes.forEach((seatCode) => {
            if (seatCodes.includes(seatCode)) {
                conflictingSeatCodes.add(seatCode);
            }
        });
    });

    return Array.from(conflictingSeatCodes);
};

// Phát hành vé cho 1 booking đã thanh toán (idempotent)
const issueTickets = async (booking) => {
    const showtime = await Showtime.findById(booking.showtime);
    if (!showtime) return;

    const room = await Room.findById(showtime.room);
    if (!room) return;

    const existingTickets = await Ticket.find({ booking: booking._id }).select('seatCode');
    const issuedSeatCodes = new Set(existingTickets.map((ticket) => ticket.seatCode));

    for (const seatCode of booking.seatCodes) {
        if (issuedSeatCodes.has(seatCode)) continue;

        const seat = room.seatLayout.find((item) => item.seatCode === seatCode);
        if (!seat) continue;

        const pricingItem = showtime.pricing.find(
            (price) => price.seatTypeId.toString() === seat.seatTypeId.toString()
        );

        await Ticket.create({
            booking: booking._id,
            showtime: booking.showtime,
            seatCode,
            seatType: seat.seatTypeId,
            price: pricingItem ? pricingItem.price : 0
        });
    }

    await SeatLock.updateMany(
        {
            showtime: booking.showtime,
            seatCode: { $in: booking.seatCodes },
            user: booking.user
        },
        { status: 'converted' }
    );
};

const handlePaymentSuccess = async (payment) => {
    const bookingIds = (payment.bookings || []).map((booking) => booking._id || booking);
    const bookings = await Booking.find({ _id: { $in: bookingIds } });
    if (bookings.length === 0) {
        throw httpError('Booking không tồn tại.', 404);
    }

    // Thanh toán đã xử lý trước đó: chỉ đảm bảo vé đã được phát hành (idempotent)
    if (payment.status === 'completed') {
        for (const booking of bookings) {
            if (booking.status === 'paid') await issueTickets(booking);
        }
        return;
    }

    // Kiểm tra tất cả booking trước khi cập nhật
    const now = new Date();
    for (const booking of bookings) {
        if (booking.status !== 'pending_payment') {
            throw httpError('Một hoặc nhiều booking không còn ở trạng thái chờ thanh toán.', 422);
        }
        if (booking.expiresAt && booking.expiresAt <= now) {
            await closePendingBooking(booking, 'expired');
            throw httpError('Một trong các booking đã hết hạn thanh toán.', 422);
        }

        const conflictingSeatCodes = await findConflictingSeatCodes({ booking });
        if (conflictingSeatCodes.length > 0) {
            throw httpError(`Ghế đã có người đặt: ${conflictingSeatCodes.join(', ')}`, 409);
        }
    }

    const expectedAmount = bookings.reduce((sum, booking) => sum + booking.totalAmount, 0);
    if (expectedAmount !== payment.amount) {
        payment.status = 'failed';
        await payment.save();
        throw httpError('Số tiền đơn hàng đã thay đổi. Vui lòng tạo lại giao dịch thanh toán.', 409);
    }

    // Chuyển trạng thái payment một cách nguyên tử để tránh xử lý 2 lần (webhook + redirect)
    const claimed = await Payment.findOneAndUpdate(
        { _id: payment._id, status: 'pending' },
        { status: 'completed', paidAt: now, transactionId: payment.transactionId },
        { returnDocument: 'after' }
    );
    if (!claimed) {
        const current = await Payment.findById(payment._id);
        if (current?.status === 'completed') return;
        throw httpError('Giao dịch không còn ở trạng thái chờ thanh toán.', 422);
    }
    payment.status = claimed.status;
    payment.paidAt = claimed.paidAt;

    for (const booking of bookings) {
        const paidBooking = await Booking.findOneAndUpdate(
            { _id: booking._id, status: 'pending_payment' },
            { status: 'paid', paymentProvider: payment.provider },
            { returnDocument: 'after' }
        );
        await issueTickets(paidBooking || booking);
    }
};

// POST /payments/create
exports.createPayment = async (req, res, next) => {
    try {
        const { bookingId, bookingIds: inputBookingIds, provider } = req.body;
        const rawIds = Array.isArray(inputBookingIds) ? inputBookingIds : (bookingId ? [bookingId] : []);
        const bookingIds = [...new Set(rawIds.map(String))];

        if (bookingIds.length === 0) {
            return sendError(res, 'Vui lòng cung cấp bookingId hoặc bookingIds.', 400);
        }
        if (bookingIds.length > 20 || bookingIds.some((id) => !mongoose.isValidObjectId(id))) {
            return sendError(res, 'Danh sách booking không hợp lệ.', 400);
        }
        if (!provider || !PAYMENT_PROVIDERS.includes(provider)) {
            return sendError(res, 'Vui lòng chọn phương thức thanh toán hợp lệ.', 400);
        }

        const bookings = await Booking.find({ _id: { $in: bookingIds } });
        if (bookings.length !== bookingIds.length) {
            return sendError(res, 'Một hoặc nhiều booking không tồn tại.', 404);
        }

        let totalAmount = 0;
        for (const booking of bookings) {
            if (!canAccessBooking(req.user, booking.user)) {
                return sendError(res, 'Bạn không có quyền thanh toán một trong các booking này.', 403);
            }
            if (booking.status !== 'pending_payment') {
                return sendError(res, 'Một hoặc nhiều booking không ở trạng thái chờ thanh toán.', 422);
            }
            if (booking.expiresAt && booking.expiresAt <= new Date()) {
                await closePendingBooking(booking, 'expired');
                return sendError(res, 'Một hoặc nhiều booking đã hết hạn thanh toán.', 422);
            }

            const conflictingSeatCodes = await findConflictingSeatCodes({ booking });
            if (conflictingSeatCodes.length > 0) {
                return sendError(res, `Ghế đã có người đặt: ${conflictingSeatCodes.join(', ')}`, 409);
            }

            totalAmount += booking.totalAmount;
        }

        // Dùng lại giao dịch đang chờ nếu cùng booking, cùng cổng và cùng số tiền
        const existingPendingPayment = await Payment.findOne({
            bookings: { $all: bookingIds, $size: bookingIds.length },
            provider,
            amount: totalAmount,
            status: 'pending'
        }).sort({ createdAt: -1 });

        if (existingPendingPayment && (existingPendingPayment.paymentUrl || !GATEWAY_PROVIDERS.includes(provider))) {
            return sendSuccess(res, {
                payment: existingPendingPayment,
                paymentId: existingPendingPayment._id,
                provider: existingPendingPayment.provider,
                paymentUrl: existingPendingPayment.paymentUrl
            }, 'Reused pending payment');
        }

        const payment = await Payment.create({
            bookings: bookingIds,
            provider,
            amount: totalAmount,
            status: 'pending'
        });

        if (GATEWAY_PROVIDERS.includes(provider) && isMockPaymentEnabled()) {
            const appBaseUrl = `${req.protocol}://${req.get('host')}`;
            payment.paymentUrl = `${appBaseUrl}/api/v1/payments/mock-gateway/${payment._id}?provider=${provider}`;
            await payment.save();
        }

        sendSuccess(res, {
            payment,
            paymentId: payment._id,
            provider: payment.provider,
            paymentUrl: payment.paymentUrl
        }, 'Payment created', 201);
    } catch (err) {
        next(err);
    }
};

// GET /payments/:paymentId
exports.getPayment = async (req, res, next) => {
    try {
        const payment = await Payment.findById(req.params.paymentId).populate('bookings');
        if (!payment) return sendError(res, 'Payment không tồn tại.', 404);

        if (!canAccessPayment(req.user, payment)) {
            return sendError(res, 'Bạn không có quyền xem giao dịch này.', 403);
        }
        sendSuccess(res, { payment });
    } catch (err) {
        next(err);
    }
};

// GET /payments/booking/:bookingId
exports.getPaymentByBooking = async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.bookingId);
        if (!booking) return sendError(res, 'Booking không tồn tại.', 404);
        if (!canAccessBooking(req.user, booking.user)) {
            return sendError(res, 'Bạn không có quyền xem giao dịch cho booking này.', 403);
        }

        const payments = await Payment.find({ bookings: booking._id }).sort({ createdAt: -1 });
        sendSuccess(res, { payments });
    } catch (err) {
        next(err);
    }
};

// Xác thực chữ ký webhook: header "x-signature" = HMAC-SHA256(rawBody, PAYMENT_WEBHOOK_SECRET) dạng hex
const verifyWebhookSignature = (req) => {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET;
    const signature = req.get('x-signature');
    if (!secret || !signature || !req.rawBody) return false;

    const expected = crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const signatureBuf = Buffer.from(String(signature), 'utf8');
    return expectedBuf.length === signatureBuf.length && crypto.timingSafeEqual(expectedBuf, signatureBuf);
};

// POST /payments/webhook/:provider
exports.webhook = async (req, res, next) => {
    try {
        if (!process.env.PAYMENT_WEBHOOK_SECRET) {
            return sendError(res, 'Webhook thanh toán chưa được cấu hình.', 503);
        }
        if (!verifyWebhookSignature(req)) {
            return sendError(res, 'Chữ ký webhook không hợp lệ.', 401);
        }

        const { provider } = req.params;
        const rawData = req.body || {};
        const paymentId = rawData.orderId || rawData.paymentId || rawData.requestId;
        const resultCode = rawData.resultCode ?? rawData.vnp_ResponseCode;

        if (!mongoose.isValidObjectId(paymentId)) {
            return sendError(res, 'Payment not found', 404);
        }

        const payment = await Payment.findById(paymentId);
        if (!payment) {
            return sendError(res, 'Payment not found', 404);
        }

        await PaymentEvent.create({
            payment: payment._id,
            eventType: `webhook_${provider}`,
            rawData,
            source: provider
        });

        // Đã xử lý rồi -> bỏ qua (webhook có thể được gửi lại nhiều lần)
        if (payment.status !== 'pending') {
            return res.status(200).json({ success: true, message: 'Webhook already processed' });
        }

        const isSuccess = resultCode === '00' || resultCode === 0 || resultCode === '0';
        if (isSuccess) {
            payment.transactionId = rawData.transactionId || rawData.vnp_TransactionNo;
            await handlePaymentSuccess(payment);
        } else {
            payment.status = 'failed';
            await payment.save();

            const bookings = await Booking.find({ _id: { $in: payment.bookings }, status: 'pending_payment' });
            for (const booking of bookings) {
                await closePendingBooking(booking, 'cancelled');
            }
        }

        res.status(200).json({ success: true, message: 'Webhook processed' });
    } catch (err) {
        next(err);
    }
};

// GET /payments/return/:provider
exports.paymentReturn = async (req, res, next) => {
    try {
        const paymentId = req.query.orderId || req.query.vnp_TxnRef;
        if (!paymentId || !mongoose.isValidObjectId(paymentId)) {
            return sendError(res, 'Missing payment reference', 400);
        }

        const payment = await Payment.findById(paymentId).populate('bookings');
        if (!payment) {
            return sendError(res, 'Payment not found', 404);
        }

        const primaryBooking = payment.bookings && payment.bookings.length > 0 ? payment.bookings[0] : null;

        sendSuccess(res, {
            paymentId: payment._id,
            status: payment.status,
            bookingId: primaryBooking ? primaryBooking._id : null,
            bookingCode: primaryBooking ? primaryBooking.bookingCode : null
        }, 'Payment return processed');
    } catch (err) {
        next(err);
    }
};

// GET /payments/mock-gateway/:paymentId  (chỉ dùng khi phát triển / demo)
exports.mockGateway = async (req, res, next) => {
    try {
        if (!isMockPaymentEnabled()) {
            return sendError(res, 'Cổng thanh toán giả lập đã bị tắt.', 404);
        }

        const payment = await Payment.findById(req.params.paymentId).populate('bookings');
        if (!payment) return sendError(res, 'Payment không tồn tại.', 404);

        if (payment.status === 'completed') {
            await handlePaymentSuccess(payment);
            return redirectToCheckout(req, res, payment, 'success');
        }

        if (payment.status !== 'pending') {
            return redirectToCheckout(req, res, payment, 'failed');
        }

        payment.transactionId = `MOCK_${Date.now()}`;
        try {
            await handlePaymentSuccess(payment);
        } catch (err) {
            if (err.statusCode && err.statusCode < 500) {
                return redirectToCheckout(req, res, payment, 'failed');
            }
            throw err;
        }

        await PaymentEvent.create({
            payment: payment._id,
            eventType: 'mock_gateway_success',
            rawData: { provider: payment.provider, mode: 'mock_gateway' },
            source: 'mock_gateway'
        });

        return redirectToCheckout(req, res, payment, 'success');
    } catch (err) {
        next(err);
    }
};

// POST /payments/simulate-success/:paymentId  (chỉ dùng khi phát triển / demo)
exports.simulateSuccess = async (req, res, next) => {
    try {
        if (!isMockPaymentEnabled()) {
            return sendError(res, 'Chức năng giả lập thanh toán đã bị tắt.', 404);
        }

        const payment = await Payment.findById(req.params.paymentId).populate('bookings');
        if (!payment) return sendError(res, 'Payment không tồn tại.', 404);

        if (!canAccessPayment(req.user, payment)) {
            return sendError(res, 'Bạn không có quyền thao tác giao dịch này.', 403);
        }
        if (payment.status !== 'pending') {
            return sendError(res, 'Payment không ở trạng thái pending.', 422);
        }

        payment.transactionId = `SIM_${Date.now()}`;
        await handlePaymentSuccess(payment);

        await PaymentEvent.create({
            payment: payment._id,
            eventType: 'simulated_success',
            rawData: { note: 'DEV simulated payment' },
            source: 'simulator'
        });

        const primaryBooking = payment.bookings && payment.bookings.length > 0
            ? await Booking.findById(payment.bookings[0]._id)
            : null;
        sendSuccess(res, {
            paymentId: payment._id,
            status: 'completed',
            bookingStatus: primaryBooking ? primaryBooking.status : 'paid',
            bookingCode: primaryBooking ? primaryBooking.bookingCode : 'MULTI'
        }, 'Payment simulated successfully');
    } catch (err) {
        next(err);
    }
};
