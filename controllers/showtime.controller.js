const Showtime = require('../models/showtime');
const Room = require('../models/room');
const SeatLock = require('../models/seatLock');
const Ticket = require('../models/ticket');
const Booking = require('../models/booking');
const Movie = require('../models/movie');
const { sendSuccess, sendError } = require('../utils/response');
const { getLocalDayRange } = require('../utils/query');
const { BOOKABLE_SHOWTIME_STATUSES } = require('../config/booking');

// Thời gian dọn phòng giữa 2 suất chiếu (phút)
const CLEANING_BUFFER_MINUTES = Number(process.env.SHOWTIME_BUFFER_MINUTES || 15);

// Kiểm tra dữ liệu suất chiếu và lịch phòng bị trùng
const validateShowtimeData = async ({ movie, cinema, room, startTime, endTime, pricing }, ignoreId = null) => {
    const [movieDoc, roomDoc] = await Promise.all([
        Movie.findById(movie),
        Room.findById(room)
    ]);

    if (!movieDoc) return { error: 'Phim không tồn tại.', statusCode: 404 };
    if (!roomDoc) return { error: 'Phòng chiếu không tồn tại.', statusCode: 404 };
    if (roomDoc.cinema.toString() !== cinema.toString()) {
        return { error: 'Phòng chiếu không thuộc rạp đã chọn.', statusCode: 400 };
    }

    const start = new Date(startTime);
    if (Number.isNaN(start.getTime())) {
        return { error: 'Thời gian bắt đầu không hợp lệ.', statusCode: 400 };
    }

    // Không truyền endTime -> tự tính theo thời lượng phim
    const end = endTime ? new Date(endTime) : new Date(start.getTime() + movieDoc.durationMinutes * 60 * 1000);
    if (Number.isNaN(end.getTime()) || end <= start) {
        return { error: 'Thời gian kết thúc phải sau thời gian bắt đầu.', statusCode: 400 };
    }

    if (pricing !== undefined) {
        if (!Array.isArray(pricing) || pricing.length === 0) {
            return { error: 'Vui lòng nhập bảng giá vé.', statusCode: 400 };
        }
        if (pricing.some((item) => !item || !item.seatTypeId || !(Number(item.price) >= 0))) {
            return { error: 'Bảng giá vé không hợp lệ.', statusCode: 400 };
        }
    }

    const bufferMs = CLEANING_BUFFER_MINUTES * 60 * 1000;
    const overlapQuery = {
        room: roomDoc._id,
        status: { $ne: 'cancelled' },
        startTime: { $lt: new Date(end.getTime() + bufferMs) },
        endTime: { $gt: new Date(start.getTime() - bufferMs) }
    };
    if (ignoreId) overlapQuery._id = { $ne: ignoreId };

    const overlap = await Showtime.findOne(overlapQuery).populate('movie', 'title');
    if (overlap) {
        const time = overlap.startTime.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
        return {
            error: `Phòng đã có suất chiếu "${overlap.movie?.title || 'khác'}" lúc ${time} (cần cách nhau ít nhất ${CLEANING_BUFFER_MINUTES} phút).`,
            statusCode: 409
        };
    }

    return { startTime: start, endTime: end };
};

// GET /showtimes
exports.getShowtimes = async (req, res, next) => {
    try {
        const { movieId, cinemaId, date, roomId, status, upcoming, includeCancelled } = req.query;
        const query = {};

        if (movieId) query.movie = movieId;
        if (cinemaId) query.cinema = cinemaId;
        if (roomId) query.room = roomId;

        // Mặc định ẩn suất đã hủy (admin truyền includeCancelled=true để xem tất cả)
        if (status) query.status = String(status);
        else if (includeCancelled !== 'true') query.status = { $ne: 'cancelled' };

        // Lọc theo ngày theo giờ Việt Nam (không phải UTC)
        if (date) {
            const range = getLocalDayRange(date);
            if (!range) return sendError(res, 'Ngày không hợp lệ (định dạng YYYY-MM-DD).', 400);
            query.startTime = { $gte: range.start, $lt: range.end };
        }

        // Chỉ lấy suất chưa chiếu
        if (upcoming === 'true') {
            query.startTime = { ...(query.startTime || {}), $gt: new Date() };
        }

        const showtimes = await Showtime.find(query)
            .populate('movie', 'title slug posterUrl durationMinutes ageRating')
            .populate('cinema', 'name code city')
            .populate('room', 'name screenType')
            .populate('pricing.seatTypeId', 'name code')
            .sort({ startTime: 1 });

        sendSuccess(res, { showtimes });
    } catch (err) {
        next(err);
    }
};

// GET /showtimes/:showtimeId
exports.getShowtime = async (req, res, next) => {
    try {
        const showtime = await Showtime.findById(req.params.showtimeId)
            .populate('movie')
            .populate('cinema')
            .populate('room')
            .populate('pricing.seatTypeId');

        if (!showtime) return sendError(res, 'Suất chiếu không tồn tại.', 404);
        sendSuccess(res, { showtime });
    } catch (err) {
        next(err);
    }
};

// GET /showtimes/:showtimeId/seats
exports.getSeats = async (req, res, next) => {
    try {
        const showtime = await Showtime.findById(req.params.showtimeId);
        if (!showtime) return sendError(res, 'Suất chiếu không tồn tại.', 404);

        const room = await Room.findById(showtime.room)
            .populate('seatLayout.seatTypeId', 'name code baseSurcharge color');
        if (!room) return sendError(res, 'Phòng chiếu không tồn tại.', 404);

        const now = new Date();

        const [locks, tickets, activeBookings] = await Promise.all([
            // Ghế đang được giữ
            SeatLock.find({
                showtime: showtime._id,
                status: 'locked',
                expiresAt: { $gt: now }
            }).select('seatCode'),
            // Ghế đã bán
            Ticket.find({
                showtime: showtime._id,
                status: { $in: ['active', 'used'] }
            }).select('seatCode'),
            Booking.find({
                showtime: showtime._id,
                $or: [
                    { status: 'paid' },
                    { status: 'pending_payment', expiresAt: { $gt: now } }
                ]
            }).select('seatCodes status')
        ]);

        const lockedSeats = new Set(locks.map(l => l.seatCode));
        const soldSeats = new Set(tickets.map(t => t.seatCode));

        activeBookings.forEach((booking) => {
            booking.seatCodes.forEach((seatCode) => {
                if (booking.status === 'paid') {
                    soldSeats.add(seatCode);
                } else {
                    lockedSeats.add(seatCode);
                }
            });
        });

        // Map trạng thái từng ghế
        const seats = room.seatLayout.map(seat => {
            let status = 'available';
            if (soldSeats.has(seat.seatCode)) status = 'sold';
            else if (lockedSeats.has(seat.seatCode)) status = 'locked';
            if (!seat.isActive) status = 'inactive';

            // Tìm giá theo loại ghế
            const seatTypeId = seat.seatTypeId?._id || seat.seatTypeId;
            const pricingItem = seatTypeId && showtime.pricing.find(
                p => p.seatTypeId.toString() === seatTypeId.toString()
            );

            return {
                seatCode: seat.seatCode,
                row: seat.row,
                col: seat.col,
                seatType: seat.seatTypeId?.name || seat.seatTypeId,
                zone: seat.zone,
                price: pricingItem ? pricingItem.price : 0,
                status
            };
        });

        sendSuccess(res, {
            showtimeId: showtime._id,
            bookable: BOOKABLE_SHOWTIME_STATUSES.includes(showtime.status) && showtime.startTime > now,
            roomName: room.name,
            screenType: room.screenType,
            seats
        });
    } catch (err) {
        next(err);
    }
};

// POST /showtimes (admin)
exports.createShowtime = async (req, res, next) => {
    try {
        const { movieId, cinemaId, roomId, startTime, endTime, pricing, status } = req.body;
        if (!movieId || !cinemaId || !roomId || !startTime) {
            return sendError(res, 'Vui lòng nhập đủ phim, rạp, phòng và thời gian bắt đầu.', 400);
        }

        const checked = await validateShowtimeData({
            movie: movieId, cinema: cinemaId, room: roomId, startTime, endTime, pricing: pricing ?? []
        });
        if (checked.error) return sendError(res, checked.error, checked.statusCode);

        const showtime = await Showtime.create({
            movie: movieId,
            cinema: cinemaId,
            room: roomId,
            startTime: checked.startTime,
            endTime: checked.endTime,
            pricing,
            status
        });
        sendSuccess(res, { showtime }, 'Showtime created', 201);
    } catch (err) {
        next(err);
    }
};

// PUT /showtimes/:showtimeId (admin)
exports.updateShowtime = async (req, res, next) => {
    try {
        const { movieId, cinemaId, roomId, ...updateData } = req.body;
        if (movieId) updateData.movie = movieId;
        if (cinemaId) updateData.cinema = cinemaId;
        if (roomId) updateData.room = roomId;

        const current = await Showtime.findById(req.params.showtimeId);
        if (!current) return sendError(res, 'Suất chiếu không tồn tại.', 404);

        // Đổi lịch / phòng / phim, hoặc khôi phục suất đã hủy -> kiểm tra lại trùng lịch
        const scheduleChanged = ['movie', 'cinema', 'room', 'startTime', 'endTime', 'pricing']
            .some((key) => updateData[key] !== undefined) ||
            (current.status === 'cancelled' && updateData.status && updateData.status !== 'cancelled');

        if (scheduleChanged && updateData.status !== 'cancelled') {
            const checked = await validateShowtimeData({
                movie: updateData.movie || current.movie,
                cinema: updateData.cinema || current.cinema,
                room: updateData.room || current.room,
                startTime: updateData.startTime || current.startTime,
                endTime: updateData.endTime || (updateData.startTime ? undefined : current.endTime),
                pricing: updateData.pricing
            }, current._id);
            if (checked.error) return sendError(res, checked.error, checked.statusCode);
            updateData.startTime = checked.startTime;
            updateData.endTime = checked.endTime;
        }

        const showtime = await Showtime.findByIdAndUpdate(
            req.params.showtimeId,
            updateData,
            { returnDocument: 'after', runValidators: true }
        );
        sendSuccess(res, { showtime }, 'Showtime updated');
    } catch (err) {
        next(err);
    }
};

// DELETE /showtimes/:showtimeId (admin) - hủy suất chiếu
exports.deleteShowtime = async (req, res, next) => {
    try {
        const showtime = await Showtime.findByIdAndUpdate(
            req.params.showtimeId,
            { status: 'cancelled' },
            { returnDocument: 'after' }
        );
        if (!showtime) return sendError(res, 'Suất chiếu không tồn tại.', 404);
        sendSuccess(res, { showtime }, 'Showtime cancelled');
    } catch (err) {
        next(err);
    }
};
