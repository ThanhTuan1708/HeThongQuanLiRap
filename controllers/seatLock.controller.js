const SeatLock = require('../models/seatLock');
const Ticket = require('../models/ticket');
const Booking = require('../models/booking');
const { sendSuccess, sendError } = require('../utils/response');
const { SEAT_LOCK_MINUTES } = require('../config/booking');
const {
    normalizeSeatCodes,
    getBookableShowtime,
    assertSeatsExist
} = require('../services/booking.service');

// POST /showtimes/:showtimeId/seat-locks
exports.lockSeats = async (req, res, next) => {
    try {
        const { showtimeId } = req.params;
        const userId = req.user._id;
        const seatCodes = normalizeSeatCodes(req.body.seatCodes);

        const { room } = await getBookableShowtime(showtimeId);
        assertSeatsExist(room, seatCodes);

        const now = new Date();

        // Kiểm tra ghế đã bán
        const soldTickets = await Ticket.find({
            showtime: showtimeId,
            seatCode: { $in: seatCodes },
            status: { $in: ['active', 'used'] }
        }).select('seatCode');
        if (soldTickets.length > 0) {
            const soldCodes = soldTickets.map(t => t.seatCode);
            return sendError(res, `Ghế đã được bán: ${soldCodes.join(', ')}`, 409);
        }

        const activeBookings = await Booking.find({
            showtime: showtimeId,
            seatCodes: { $in: seatCodes },
            $or: [
                { status: 'paid' },
                { status: 'pending_payment', expiresAt: { $gt: now } }
            ]
        }).select('seatCodes');

        if (activeBookings.length > 0) {
            const reservedCodes = new Set();
            activeBookings.forEach((booking) => {
                booking.seatCodes.forEach((seatCode) => {
                    if (seatCodes.includes(seatCode)) {
                        reservedCodes.add(seatCode);
                    }
                });
            });
            return sendError(res, `Ghế đã có người đặt: ${Array.from(reservedCodes).join(', ')}`, 409);
        }

        // Kiểm tra ghế đang bị lock bởi user khác
        const existingLocks = await SeatLock.find({
            showtime: showtimeId,
            seatCode: { $in: seatCodes },
            status: 'locked',
            expiresAt: { $gt: now },
            user: { $ne: userId }
        }).select('seatCode');
        if (existingLocks.length > 0) {
            const lockedCodes = existingLocks.map(l => l.seatCode);
            return sendError(res, `Ghế đang được giữ bởi người khác: ${lockedCodes.join(', ')}`, 409);
        }

        // Dọn lock đã hết hạn của các ghế này (TTL index của MongoDB chỉ chạy ~60s/lần,
        // nếu không xóa, unique index sẽ chặn việc giữ lại ghế vừa hết hạn)
        await SeatLock.deleteMany({
            showtime: showtimeId,
            seatCode: { $in: seatCodes },
            status: 'locked',
            expiresAt: { $lte: now }
        });

        // Xóa lock cũ (chưa chuyển thành booking) của user này cho suất chiếu này
        await SeatLock.deleteMany({
            showtime: showtimeId,
            user: userId,
            status: 'locked'
        });

        // Tạo lock mới
        const expiresAt = new Date(Date.now() + SEAT_LOCK_MINUTES * 60 * 1000);
        const locks = seatCodes.map(seatCode => ({
            showtime: showtimeId,
            seatCode,
            user: userId,
            status: 'locked',
            expiresAt
        }));

        await SeatLock.insertMany(locks);

        sendSuccess(res, {
            lockExpiresAt: expiresAt,
            seatCodes
        }, 'Seats locked successfully');
    } catch (err) {
        // Duplicate key = ghế vừa bị người khác giữ (race condition)
        if (err.code === 11000) {
            return sendError(res, 'Một hoặc nhiều ghế vừa được người khác giữ. Vui lòng chọn ghế khác.', 409);
        }
        next(err);
    }
};

// DELETE /showtimes/:showtimeId/seat-locks
exports.unlockSeats = async (req, res, next) => {
    try {
        const { showtimeId } = req.params;
        const seatCodes = normalizeSeatCodes(req.body?.seatCodes);
        const userId = req.user._id;

        await SeatLock.deleteMany({
            showtime: showtimeId,
            seatCode: { $in: seatCodes },
            user: userId,
            status: 'locked'
        });

        sendSuccess(res, { seatCodes }, 'Seats unlocked successfully');
    } catch (err) {
        next(err);
    }
};
