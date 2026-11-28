// Tiện ích xử lý query string an toàn

// Escape ký tự đặc biệt để dùng chuỗi người dùng nhập trong $regex
// (tránh lỗi regex không hợp lệ và ReDoS)
const escapeRegex = (value = '') => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Chuẩn hóa page/limit: luôn là số nguyên dương, limit có trần
const parsePagination = (query = {}, { defaultLimit = 10, maxLimit = 100 } = {}) => {
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || defaultLimit, 1), maxLimit);
    return { page, limit, skip: (page - 1) * limit };
};

const buildPagination = ({ page, limit }, total) => ({
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit)
});

// Múi giờ của rạp (mặc định Việt Nam, UTC+7)
const TZ_OFFSET = process.env.APP_TZ_OFFSET || '+07:00';

// "2026-11-28" -> khoảng [00:00, 24:00) theo giờ địa phương của rạp
const getLocalDayRange = (dateString) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateString))) return null;
    const start = new Date(`${dateString}T00:00:00${TZ_OFFSET}`);
    if (Number.isNaN(start.getTime())) return null;
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    return { start, end };
};

// Đầu ngày hôm nay theo giờ địa phương của rạp
const getLocalStartOfToday = () => {
    const sign = TZ_OFFSET.startsWith('-') ? -1 : 1;
    const [hours, minutes] = TZ_OFFSET.slice(1).split(':').map(Number);
    const offsetMs = sign * ((hours * 60) + (minutes || 0)) * 60 * 1000;
    const localNow = new Date(Date.now() + offsetMs);
    const dateString = localNow.toISOString().slice(0, 10);
    return getLocalDayRange(dateString).start;
};

module.exports = {
    escapeRegex,
    parsePagination,
    buildPagination,
    getLocalDayRange,
    getLocalStartOfToday
};
