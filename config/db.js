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
        const conn = await mongoose.connect(process.env.MONGO_URI, {
            serverSelectionTimeoutMS: 10000
        });
        console.log(`MongoDB Connected: ${conn.connection.host}`);
        await migrateLegacyIndexes();
        return conn;
    } catch (err) {
        console.error(`MongoDB Connection Error: ${err.message}`);
        process.exit(1);
    }
};

module.exports = connectDB;
