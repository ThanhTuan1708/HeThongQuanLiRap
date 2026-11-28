const User = require('../models/user');
const Booking = require('../models/booking');
const { sendSuccess, sendError } = require('../utils/response');
const { parsePagination, buildPagination } = require('../utils/query');

// GET /users/profile
exports.getProfile = async (req, res, next) => {
    try {
        const user = await User.findById(req.user._id);
        sendSuccess(res, { user });
    } catch (err) {
        next(err);
    }
};

// PUT /users/profile
exports.updateProfile = async (req, res, next) => {
    try {
        const { fullName, phone } = req.body;
        const update = {};

        if (fullName !== undefined) {
            if (typeof fullName !== 'string' || !fullName.trim()) {
                return sendError(res, 'Tên không được để trống.', 400);
            }
            update.fullName = fullName.trim().slice(0, 100);
        }
        if (phone !== undefined) {
            if (phone && (typeof phone !== 'string' || !/^[0-9+\s-]{8,15}$/.test(phone.trim()))) {
                return sendError(res, 'Số điện thoại không hợp lệ.', 400);
            }
            update.phone = phone ? phone.trim() : '';
        }

        const user = await User.findByIdAndUpdate(
            req.user._id,
            update,
            { returnDocument: 'after', runValidators: true }
        );
        sendSuccess(res, { user }, 'Profile updated');
    } catch (err) {
        next(err);
    }
};

// GET /users/bookings
exports.getUserBookings = async (req, res, next) => {
    try {
        const { status } = req.query;
        const pagination = parsePagination(req.query);
        const query = { user: req.user._id };
        if (status) query.status = String(status);

        const [bookings, total] = await Promise.all([
            Booking.find(query)
                .populate('showtime')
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
