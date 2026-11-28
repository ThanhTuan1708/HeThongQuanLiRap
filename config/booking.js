// Cấu hình nghiệp vụ đặt vé (có thể ghi đè qua biến môi trường)
module.exports = {
    // Thời gian giữ ghế (phút) sau khi người dùng chọn ghế
    SEAT_LOCK_MINUTES: Number(process.env.SEAT_LOCK_MINUTES || 10),
    // Thời gian chờ thanh toán của 1 booking (phút)
    BOOKING_HOLD_MINUTES: Number(process.env.BOOKING_HOLD_MINUTES || 10),
    // Số ghế tối đa trong 1 lần đặt
    MAX_SEATS_PER_BOOKING: Number(process.env.MAX_SEATS_PER_BOOKING || 8),
    // Ngừng bán vé trước giờ chiếu bao nhiêu phút
    STOP_SELLING_BEFORE_MINUTES: Number(process.env.STOP_SELLING_BEFORE_MINUTES || 0),
    // Trạng thái suất chiếu còn cho phép đặt vé
    BOOKABLE_SHOWTIME_STATUSES: ['open', 'now_playing']
};
