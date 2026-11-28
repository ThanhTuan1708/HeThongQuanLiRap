const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const errorHandler = require('./middleware/errorHandler');
const { startBookingMaintenance } = require('./services/booking.service');

// Load env vars
dotenv.config();

// Kiểm tra biến môi trường bắt buộc trước khi chạy
// MONGO_URI không bắt buộc: mặc định mongodb://127.0.0.1:27017/QuanLiRapChieuPhim (xem config/db.js)
const REQUIRED_ENV = ['JWT_SECRET'];
const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key]);
if (missingEnv.length > 0) {
    console.error(`Thiếu biến môi trường: ${missingEnv.join(', ')}. Xem file .env.example.`);
    process.exit(1);
}

const app = express();
const isProduction = process.env.NODE_ENV === 'production';

if (process.env.TRUST_PROXY) {
    app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
}

// CORS: CORS_ORIGIN="http://localhost:5173,https://example.com" (bỏ trống = cho phép tất cả)
const allowedOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

app.use(helmet({
    // Cho phép frontend ở origin khác tải ảnh poster
    crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : true
}));
app.use(express.json({
    limit: '100kb',
    // Giữ lại raw body để xác thực chữ ký webhook thanh toán
    verify: (req, res, buf) => {
        if (req.originalUrl.startsWith('/api/v1/payments/webhook')) {
            req.rawBody = buf;
        }
    }
}));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
// Express 5 để req.body = undefined khi request không có body -> chuẩn hóa thành {}
app.use((req, res, next) => {
    if (req.body === undefined) req.body = {};
    next();
});
app.use('/posters', express.static(path.join(__dirname, 'public', 'posters'), { maxAge: '7d' }));

// Giới hạn số request để chống brute-force / spam
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.RATE_LIMIT_MAX || 1000),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.' }
});
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.AUTH_RATE_LIMIT_MAX || 20),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: { success: false, message: 'Bạn đã thử đăng nhập quá nhiều lần, vui lòng thử lại sau 15 phút.' }
});

app.use('/api/v1', apiLimiter);
app.use('/api/v1/auth/login', authLimiter);
app.use('/api/v1/auth/register', authLimiter);

// API Routes - /api/v1
app.use('/api/v1/auth', require('./routes/auth.routes'));
app.use('/api/v1/users', require('./routes/user.routes'));
app.use('/api/v1/movies', require('./routes/movie.routes'));
app.use('/api/v1/cinemas', require('./routes/cinema.routes'));
app.use('/api/v1/rooms', require('./routes/room.routes'));
app.use('/api/v1/seat-types', require('./routes/seatType.routes'));
app.use('/api/v1/showtimes', require('./routes/showtime.routes'));
app.use('/api/v1/bookings', require('./routes/booking.routes'));
app.use('/api/v1/promotions', require('./routes/promotion.routes'));
app.use('/api/v1/payments', require('./routes/payment.routes'));
app.use('/api/v1/tickets', require('./routes/ticket.routes'));
app.use('/api/v1/admin', require('./routes/admin.routes'));

// Health check
app.get('/', (req, res) => {
    res.json({
        success: true,
        message: 'Hệ Thống Quản Lý Rạp Chiếu Phim - API v1',
        endpoints: '/api/v1'
    });
});

app.get('/health', (req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    res.status(dbReady ? 200 : 503).json({
        success: dbReady,
        database: dbReady ? 'connected' : 'disconnected',
        uptime: Math.round(process.uptime())
    });
});

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: `Route ${req.originalUrl} not found`
    });
});

// Error handler
app.use(errorHandler);

// Start server sau khi đã kết nối DB
const PORT = process.env.PORT || 3000;

const start = async () => {
    await connectDB();
    startBookingMaintenance();
    const server = app.listen(PORT, () => {
        console.log(`🎬 Server running on http://localhost:${PORT} (${isProduction ? 'production' : 'development'})`);
        console.log(`📌 API Base: http://localhost:${PORT}/api/v1`);
    });

    const shutdown = (signal) => {
        console.log(`${signal} received, shutting down...`);
        server.close(async () => {
            await mongoose.connection.close();
            process.exit(0);
        });
        setTimeout(() => process.exit(1), 10000).unref();
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
};

if (require.main === module) {
    start();
}

module.exports = app;
