const mongoose = require('mongoose');

// Gỡ các index cũ không còn phù hợp với schema hiện tại (chạy 1 lần, an toàn nếu không tồn tại)
const migrateLegacyIndexes = async () => {
    const legacyIndexes = [
        // Index unique cũ trên vé chặn việc bán lại ghế khi vé đã hủy
        { collection: 'tickets', name: 'showtime_1_seatCode_1' }
    ];

    for (const { collection, name } of legacyIndexes) {
        try {
            const exists = await mongoose.connection.db.collection(collection).indexExists(name);
            if (exists) {
                await mongoose.connection.db.collection(collection).dropIndex(name);
                console.log(`Đã gỡ index cũ ${collection}.${name}`);
            }
        } catch (err) {
            // Collection chưa tồn tại -> bỏ qua
            if (err.codeName !== 'NamespaceNotFound') {
                console.warn(`Không thể gỡ index ${collection}.${name}: ${err.message}`);
            }
        }
    }

    // Tạo các index mới theo schema
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
};

const connectDB = async () => {
    try {
        // Chạy local mà thiếu biến môi trường -> dùng MongoDB mặc định
        const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/QuanLiRapChieuPhim';
        console.log('🔗 Connecting to MongoDB...');

        const conn = await mongoose.connect(mongoUri, {
            serverSelectionTimeoutMS: 10000
        });
        // Chỉ in host, không in cả URI (có thể chứa mật khẩu)
        console.log(`✅ MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`);
        await migrateLegacyIndexes();
        return conn;
    } catch (err) {
        console.error(`❌ MongoDB Connection Error: ${err.message}`);
        process.exit(1);
    }
};

module.exports = connectDB;