const mongoose = require('mongoose');
const Booking = require('../models/booking');
const Showtime = require('../models/showtime');
const Room = require('../models/room');
const SeatLock = require('../models/seatLock');
const Promotion = require('../models/promotion');
const PromotionUsage = require('../models/promotionUsage');
const {
    MAX_SEATS_PER_BOOKING,
    STOP_SELLING_BEFORE_MINUTES,
    BOOKABLE_SHOWTIME_STATUSES
} = require('../config/booking');

const SEAT_CODE_PATTERN = /^[A-Z]{1,2}\d{1,3}$/;

const httpError = (message, statusCode = 400) => {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
};

// Chuẩn hóa danh sách ghế từ request: mảng chuỗi, viết hoa, không trùng, giới hạn số lượng
const normalizeSeatCodes = (seatCodes) => {
    if (!Array.isArray(seatCodes) || seatCodes.length === 0) {
        throw httpError('Vui lòng chọn ít nhất 1 ghế.', 400);
    }

    const normalized = [...new Set(seatCodes.map((code) => String(code).trim().toUpperCase()))];

    if (normalized.some((code) => !SEAT_CODE_PATTERN.test(code))) {
        throw httpError('Mã ghế không hợp lệ.', 400);
    }
    if (normalized.length > MAX_SEATS_PER_BOOKING) {
        throw httpError(`Chỉ được chọn tối đa ${MAX_SEATS_PER_BOOKING} ghế mỗi lần.`, 400);
    }

    return normalized;
};

// Lấy suất chiếu + phòng và kiểm tra còn cho phép đặt vé hay không
const getBookableShowtime = async (showtimeId) => {
    if (!mongoose.isValidObjectId(showtimeId)) {
        throw httpError('Suất chiếu không hợp lệ.', 400);
    }

    const showtime = await Showtime.findById(showtimeId);
    if (!showtime) {
        throw httpError('Suất chiếu không tồn tại.', 404);
    }
    if (!BOOKABLE_SHOWTIME_STATUSES.includes(showtime.status)) {
        throw httpError('Suất chiếu này không còn mở bán vé.', 422);
    }

    const stopSellingAt = new Date(showtime.startTime.getTime() - STOP_SELLING_BEFORE_MINUTES * 60 * 1000);
    if (stopSellingAt <= new Date()) {
        throw httpError('Suất chiếu đã bắt đầu hoặc đã ngừng bán vé.', 422);
    }

    const room = await Room.findById(showtime.room);
    if (!room) {
        throw httpError('Phòng chiếu không tồn tại.', 404);
    }
    if (room.status !== 'active') {
        throw httpError('Phòng chiếu đang tạm ngưng hoạt động.', 422);
    }

    return { showtime, room };
};

// Kiểm tra ghế có trong sơ đồ phòng và đang hoạt động
const assertSeatsExist = (room, seatCodes) => {
    const seatMap = new Map(room.seatLayout.map((seat) => [seat.seatCode, seat]));
    const invalid = seatCodes.filter((code) => {
        const seat = seatMap.get(code);
        return !seat || !seat.isActive;
    });
    if (invalid.length > 0) {
        throw httpError(`Ghế không tồn tại hoặc không khả dụng: ${invalid.join(', ')}`, 400);
    }
    return seatMap;
};

// Tính tổng tiền theo bảng giá của suất chiếu
const calculateSubtotal = (showtime, room, seatCodes) => {
    const seatMap = assertSeatsExist(room, seatCodes);
    let subtotal = 0;

    for (const code of seatCodes) {
        const seat = seatMap.get(code);
        const pricingItem = showtime.pricing.find(
            (price) => price.seatTypeId.toString() === seat.seatTypeId.toString()
        );
        if (!pricingItem) {
            throw httpError(`Chưa có giá vé cho ghế ${code}.`, 422);
        }
        subtotal += pricingItem.price;
    }

    return subtotal;
};

// Đếm số lần user đã dùng mã (chỉ tính booking đã thanh toán hoặc đang chờ thanh toán còn hạn)
const countActiveUsages = async ({ promotionId, userId, ignoreBookingId }) => {
    const usageQuery = { promotion: promotionId, user: userId };
    if (ignoreBookingId) usageQuery.booking = { $ne: ignoreBookingId };

    const usages = await PromotionUsage.find(usageQuery).populate('booking', 'status expiresAt');
    const now = new Date();
    return usages.filter(({ booking }) => booking && (
        booking.status === 'paid' ||
        (booking.status === 'pending_payment' && (!booking.expiresAt || booking.expiresAt > now))
    )).length;
};

// Kiểm tra mã khuyến mãi và tính số tiền giảm
const validatePromotion = async ({ promotionCode, userId, subtotal, showtime, ignoreBookingId = null }) => {
    if (!promotionCode) {
        return { discountAmount: 0, promo: null };
    }

    const now = new Date();
    const promo = await Promotion.findOne({
        code: String(promotionCode).trim().toUpperCase(),
        status: 'active',
        validFrom: { $lte: now },
        validTo: { $gte: now }
    });

    if (!promo) {
        throw httpError('Mã khuyến mãi không hợp lệ hoặc đã hết hạn.', 422);
    }
    if (promo.usageLimit && promo.usedCount >= promo.usageLimit) {
        throw httpError('Mã khuyến mãi đã hết lượt sử dụng.', 422);
    }
    if (subtotal < (promo.minOrderValue || 0)) {
        throw httpError(`Đơn hàng tối thiểu ${promo.minOrderValue.toLocaleString('vi-VN')} VND để áp dụng mã này.`, 422);
    }

    // Phạm vi áp dụng theo phim / rạp
    const scope = promo.applicableScope || {};
    if (showtime && scope.movieIds?.length > 0 &&
        !scope.movieIds.some((id) => id.toString() === showtime.movie.toString())) {
        throw httpError('Mã khuyến mãi không áp dụng cho phim này.', 422);
    }
    if (showtime && scope.cinemaIds?.length > 0 &&
        !scope.cinemaIds.some((id) => id.toString() === showtime.cinema.toString())) {
        throw httpError('Mã khuyến mãi không áp dụng cho rạp này.', 422);
    }

    if (promo.perUserLimit) {
        const used = await countActiveUsages({ promotionId: promo._id, userId, ignoreBookingId });
        if (used >= promo.perUserLimit) {
            throw httpError('Bạn đã sử dụng hết lượt cho mã này.', 422);
        }
    }

    let discountAmount = promo.discountType === 'percent'
        ? Math.round((subtotal * promo.discountValue) / 100)
        : promo.discountValue;

    if (promo.discountType === 'percent' && promo.maxDiscount && discountAmount > promo.maxDiscount) {
        discountAmount = promo.maxDiscount;
    }
    discountAmount = Math.min(Math.max(discountAmount, 0), subtotal);

    return { discountAmount, promo };
};

// Gỡ lượt dùng mã khuyến mãi của 1 booking (khi hủy / hết hạn / đổi mã)
const releasePromotionUsage = async (booking) => {
    if (!booking.promotionCode) return;

    const promo = await Promotion.findOne({ code: booking.promotionCode });
    if (!promo) return;

    const deletedUsage = await PromotionUsage.findOneAndDelete({
        promotion: promo._id,
        booking: booking._id
    });

    if (deletedUsage) {
        await Promotion.updateOne(
            { _id: promo._id, usedCount: { $gt: 0 } },
            { $inc: { usedCount: -1 } }
        );
    }
};

const recordPromotionUsage = async ({ promo, booking, discountAmount }) => {
    await PromotionUsage.create({
        promotion: promo._id,
        user: booking.user,
        booking: booking._id,
        discountAmount
    });
    await Promotion.updateOne({ _id: promo._id }, { $inc: { usedCount: 1 } });
};

const releaseSeatLocks = (booking) => SeatLock.deleteMany({
    showtime: booking.showtime,
    seatCode: { $in: booking.seatCodes },
    user: booking.user,
    status: 'locked'
});

// Đóng 1 booking chưa thanh toán (hủy hoặc hết hạn) và trả lại ghế + mã giảm giá
const closePendingBooking = async (booking, status = 'cancelled') => {
    const updated = await Booking.findOneAndUpdate(
        { _id: booking._id, status: 'pending_payment' },
        { status },
        { returnDocument: 'after' }
    );
    if (!updated) return null; // đã được xử lý ở nơi khác

    await releasePromotionUsage(updated);
    await releaseSeatLocks(updated);
    return updated;
};

// Quét định kỳ: chuyển booking quá hạn thanh toán sang "expired"
const expireStaleBookings = async () => {
    const stale = await Booking.find({
        status: 'pending_payment',
        expiresAt: { $lte: new Date() }
    }).limit(500);

    let count = 0;
    for (const booking of stale) {
        if (await closePendingBooking(booking, 'expired')) count += 1;
    }
    return count;
};

let maintenanceTimer = null;
const startBookingMaintenance = (intervalMs = 60 * 1000) => {
    if (maintenanceTimer) return;
    const run = () => expireStaleBookings()
        .then((count) => {
            if (count > 0) console.log(`⏱  Đã chuyển ${count} booking quá hạn sang expired.`);
        })
        .catch((err) => console.error('Lỗi khi dọn booking quá hạn:', err.message));
    run();
    maintenanceTimer = setInterval(run, intervalMs);
    maintenanceTimer.unref();
};

module.exports = {
    httpError,
    normalizeSeatCodes,
    getBookableShowtime,
    assertSeatsExist,
    calculateSubtotal,
    validatePromotion,
    releasePromotionUsage,
    recordPromotionUsage,
    releaseSeatLocks,
    closePendingBooking,
    expireStaleBookings,
    startBookingMaintenance
};
