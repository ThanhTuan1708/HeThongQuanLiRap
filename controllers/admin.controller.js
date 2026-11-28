const mongoose = require('mongoose');
const Movie = require('../models/movie');
const Showtime = require('../models/showtime');
const Booking = require('../models/booking');
const Payment = require('../models/payment');
const Ticket = require('../models/ticket');
const { sendSuccess, sendError } = require('../utils/response');
const { parsePagination, buildPagination, getLocalStartOfToday } = require('../utils/query');

const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Ho_Chi_Minh';

const parseDate = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

const buildDateRange = (dateFrom, dateTo) => {
    const range = {};
    const from = parseDate(dateFrom);
    const to = parseDate(dateTo);
    if (from) range.$gte = from;
    if (to) range.$lte = to;
    return Object.keys(range).length > 0 ? range : null;
};

// GET /admin/dashboard
exports.getDashboard = async (req, res, next) => {
    try {
        const today = getLocalStartOfToday();

        const [movieCount, showtimeCount, bookingCount, ticketCount, revenueResult, todayRevenueResult] = await Promise.all([
            Movie.countDocuments({ status: { $ne: 'ended' } }),
            Showtime.countDocuments({ status: { $in: ['open', 'now_playing'] } }),
            Booking.countDocuments({ status: 'paid' }),
            Ticket.countDocuments({ status: { $in: ['active', 'used'] } }),
            Payment.aggregate([
                { $match: { status: 'completed' } },
                { $group: { _id: null, totalRevenue: { $sum: '$amount' } } }
            ]),
            Payment.aggregate([
                { $match: { status: 'completed', paidAt: { $gte: today } } },
                { $group: { _id: null, revenue: { $sum: '$amount' } } }
            ])
        ]);

        sendSuccess(res, {
            stats: {
                movies: movieCount,
                showtimes: showtimeCount,
                bookings: bookingCount,
                tickets: ticketCount,
                totalRevenue: revenueResult[0]?.totalRevenue || 0,
                todayRevenue: todayRevenueResult[0]?.revenue || 0
            }
        });
    } catch (err) {
        next(err);
    }
};

// GET /admin/bookings
exports.getAllBookings = async (req, res, next) => {
    try {
        const { status, cinemaId, dateFrom, dateTo } = req.query;
        const pagination = parsePagination(req.query, { defaultLimit: 20, maxLimit: 100 });
        const query = {};

        if (status) query.status = String(status);
        const createdAt = buildDateRange(dateFrom, dateTo);
        if (createdAt) query.createdAt = createdAt;

        // Lọc theo rạp ngay trong query (trước khi phân trang) để tổng số và trang đúng
        if (cinemaId) {
            if (!mongoose.isValidObjectId(cinemaId)) {
                return sendError(res, 'cinemaId không hợp lệ.', 400);
            }
            const showtimeIds = await Showtime.find({ cinema: cinemaId }).distinct('_id');
            query.showtime = { $in: showtimeIds };
        }

        const [bookings, total] = await Promise.all([
            Booking.find(query)
                .populate('user', 'fullName email phone')
                .populate({
                    path: 'showtime',
                    populate: [
                        { path: 'movie', select: 'title' },
                        { path: 'cinema', select: 'name code' },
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

// GET /admin/payments
exports.getAllPayments = async (req, res, next) => {
    try {
        const { status, provider } = req.query;
        const pagination = parsePagination(req.query, { defaultLimit: 20, maxLimit: 100 });
        const query = {};
        if (status) query.status = String(status);
        if (provider) query.provider = String(provider);

        const [payments, total] = await Promise.all([
            Payment.find(query)
                .populate({
                    path: 'bookings',
                    select: 'bookingCode seatCodes totalAmount status',
                    populate: { path: 'user', select: 'fullName email' }
                })
                .sort({ createdAt: -1 })
                .skip(pagination.skip)
                .limit(pagination.limit),
            Payment.countDocuments(query)
        ]);

        sendSuccess(res, {
            payments,
            pagination: buildPagination(pagination, total)
        });
    } catch (err) {
        next(err);
    }
};

// GET /admin/revenue
exports.getRevenue = async (req, res, next) => {
    try {
        const { cinemaId, dateFrom, dateTo, groupBy = 'day' } = req.query;

        const matchStage = { status: 'completed' };
        const paidAt = buildDateRange(dateFrom, dateTo);
        if (paidAt) matchStage.paidAt = paidAt;

        let dateFormat;
        switch (groupBy) {
            case 'month': dateFormat = '%Y-%m'; break;
            case 'week': dateFormat = '%G-W%V'; break;
            default: dateFormat = '%Y-%m-%d';
        }
        const groupId = { $dateToString: { format: dateFormat, date: '$paidAt', timezone: APP_TIMEZONE } };

        let pipeline;
        if (cinemaId) {
            if (!mongoose.isValidObjectId(cinemaId)) {
                return sendError(res, 'cinemaId không hợp lệ.', 400);
            }
            // Doanh thu theo rạp: tách từng booking của giao dịch, chỉ cộng booking thuộc rạp đó
            pipeline = [
                { $match: matchStage },
                { $unwind: '$bookings' },
                { $lookup: { from: 'bookings', localField: 'bookings', foreignField: '_id', as: 'booking' } },
                { $unwind: '$booking' },
                { $lookup: { from: 'showtimes', localField: 'booking.showtime', foreignField: '_id', as: 'showtime' } },
                { $unwind: '$showtime' },
                { $match: { 'showtime.cinema': new mongoose.Types.ObjectId(String(cinemaId)) } },
                {
                    $group: {
                        _id: groupId,
                        totalRevenue: { $sum: '$booking.totalAmount' },
                        count: { $sum: 1 }
                    }
                },
                { $sort: { _id: 1 } }
            ];
        } else {
            pipeline = [
                { $match: matchStage },
                {
                    $group: {
                        _id: groupId,
                        totalRevenue: { $sum: '$amount' },
                        count: { $sum: 1 }
                    }
                },
                { $sort: { _id: 1 } }
            ];
        }

        const revenue = await Payment.aggregate(pipeline);
        sendSuccess(res, { revenue, groupBy });
    } catch (err) {
        next(err);
    }
};

// GET /admin/showtimes/report
exports.getShowtimeReport = async (req, res, next) => {
    try {
        const { cinemaId, dateFrom, dateTo } = req.query;
        const query = {};
        if (cinemaId) query.cinema = cinemaId;
        const startTime = buildDateRange(dateFrom, dateTo);
        if (startTime) query.startTime = startTime;

        const showtimes = await Showtime.find(query)
            .populate('movie', 'title')
            .populate('cinema', 'name')
            .populate('room', 'name totalSeats')
            .sort({ startTime: -1 })
            .limit(100);

        // Đếm số vé đã bán của tất cả suất chiếu trong 1 truy vấn (thay vì N truy vấn)
        const soldCounts = await Ticket.aggregate([
            {
                $match: {
                    showtime: { $in: showtimes.map((st) => st._id) },
                    status: { $in: ['active', 'used'] }
                }
            },
            { $group: { _id: '$showtime', count: { $sum: 1 } } }
        ]);
        const soldMap = new Map(soldCounts.map((item) => [item._id.toString(), item.count]));

        const report = showtimes.map((st) => {
            const ticketsSold = soldMap.get(st._id.toString()) || 0;
            const totalSeats = st.room ? st.room.totalSeats || 0 : 0;
            return {
                showtimeId: st._id,
                movie: st.movie ? st.movie.title : 'N/A',
                cinema: st.cinema ? st.cinema.name : 'N/A',
                room: st.room ? st.room.name : 'N/A',
                startTime: st.startTime,
                status: st.status,
                totalSeats,
                ticketsSold,
                occupancyRate: totalSeats > 0
                    ? Math.round((ticketsSold / totalSeats) * 100)
                    : 0
            };
        });

        sendSuccess(res, { report });
    } catch (err) {
        next(err);
    }
};
