const errorHandler = (err, req, res, next) => {
    let statusCode = err.statusCode || err.status || 500;
    let message = err.message || 'Internal Server Error';
    let errors = [];

    // Mongoose validation error
    if (err.name === 'ValidationError') {
        statusCode = 400;
        message = 'Validation error';
        errors = Object.values(err.errors).map(e => ({
            field: e.path,
            message: e.message
        }));
    }

    // Mongoose duplicate key
    if (err.code === 11000) {
        statusCode = 409;
        const field = Object.keys(err.keyValue || {})[0];
        message = field
            ? `Giá trị '${err.keyValue[field]}' đã tồn tại.`
            : 'Dữ liệu bị trùng.';
        if (field) errors = [{ field, message }];
    }

    // Mongoose CastError (invalid ObjectId)
    if (err.name === 'CastError') {
        statusCode = 400;
        message = `Giá trị không hợp lệ cho trường '${err.path}'.`;
    }

    // JSON body sai cú pháp
    if (err.type === 'entity.parse.failed') {
        statusCode = 400;
        message = 'Dữ liệu JSON không hợp lệ.';
    }

    if (err.type === 'entity.too.large') {
        statusCode = 413;
        message = 'Dữ liệu gửi lên quá lớn.';
    }

    // JWT errors
    if (err.name === 'JsonWebTokenError') {
        statusCode = 401;
        message = 'Token không hợp lệ.';
    }

    if (err.name === 'TokenExpiredError') {
        statusCode = 401;
        message = 'Token đã hết hạn.';
    }

    if (statusCode >= 500) {
        console.error('Error:', err);
        // Không lộ chi tiết lỗi nội bộ ra ngoài khi chạy production
        if (process.env.NODE_ENV === 'production') {
            message = 'Lỗi máy chủ, vui lòng thử lại sau.';
        }
    }

    res.status(statusCode).json({
        success: false,
        message,
        ...(errors.length > 0 && { errors })
    });
};

module.exports = errorHandler;
