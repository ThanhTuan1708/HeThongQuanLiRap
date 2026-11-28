// Trả về chuỗi "YYYY-MM-DD" theo giờ địa phương của trình duyệt.
// Không dùng toISOString() vì nó trả về ngày theo UTC (sai ngày trong khoảng 0h-7h ở Việt Nam).
export const toLocalDateKey = (value = new Date()) => {
    const date = value instanceof Date ? value : new Date(value);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

// Danh sách N ngày liên tiếp kể từ hôm nay (dạng "YYYY-MM-DD")
export const getUpcomingDateKeys = (count) => Array.from({ length: count }).map((_, index) => {
    const date = new Date();
    date.setDate(date.getDate() + index);
    return toLocalDateKey(date);
});

// Chuyển "YYYY-MM-DD" thành Date lúc 00:00 giờ địa phương
export const parseDateKey = (dateKey) => new Date(`${dateKey}T00:00:00`);
