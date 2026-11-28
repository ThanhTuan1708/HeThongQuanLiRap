// Unit test không cần MongoDB: chạy bằng `npm test`
const test = require('node:test');
const assert = require('node:assert/strict');

const {
    escapeRegex,
    parsePagination,
    buildPagination,
    getLocalDayRange
} = require('../utils/query');
const { normalizeSeatCodes, calculateSubtotal } = require('../services/booking.service');
const Movie = require('../models/movie');

test('escapeRegex vô hiệu hóa ký tự đặc biệt', () => {
    const pattern = new RegExp(escapeRegex('a.b*(c)'));
    assert.ok(pattern.test('a.b*(c)'));
    assert.ok(!pattern.test('axbbbc'));
    assert.doesNotThrow(() => new RegExp(escapeRegex('(((')));
});

test('parsePagination chuẩn hóa page/limit', () => {
    assert.deepEqual(parsePagination({}), { page: 1, limit: 10, skip: 0 });
    assert.deepEqual(parsePagination({ page: '3', limit: '20' }), { page: 3, limit: 20, skip: 40 });
    assert.equal(parsePagination({ page: '-2' }).page, 1);
    assert.equal(parsePagination({ limit: '100000' }).limit, 100);
    assert.equal(parsePagination({ limit: 'abc' }).limit, 10);
    assert.deepEqual(buildPagination({ page: 2, limit: 10 }, 25), { page: 2, limit: 10, total: 25, totalPages: 3 });
});

test('getLocalDayRange tính theo giờ Việt Nam (UTC+7)', () => {
    const range = getLocalDayRange('2026-12-01');
    assert.equal(range.start.toISOString(), '2026-11-30T17:00:00.000Z');
    assert.equal(range.end.toISOString(), '2026-12-01T17:00:00.000Z');
    assert.equal(getLocalDayRange('2026-12-1'), null);
    assert.equal(getLocalDayRange('abc'), null);
});

test('normalizeSeatCodes', () => {
    assert.deepEqual(normalizeSeatCodes(['a1', 'A1', ' b2 ']), ['A1', 'B2']);
    assert.throws(() => normalizeSeatCodes('A1'), { statusCode: 400 });
    assert.throws(() => normalizeSeatCodes([]), { statusCode: 400 });
    assert.throws(() => normalizeSeatCodes(['A1; drop']), { statusCode: 400 });
    assert.throws(
        () => normalizeSeatCodes(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9']),
        { statusCode: 400 }
    );
});

test('calculateSubtotal theo bảng giá loại ghế', () => {
    const normal = { toString: () => 'normal' };
    const vip = { toString: () => 'vip' };
    const room = {
        seatLayout: [
            { seatCode: 'A1', seatTypeId: normal, isActive: true },
            { seatCode: 'A2', seatTypeId: vip, isActive: true },
            { seatCode: 'A3', seatTypeId: normal, isActive: false }
        ]
    };
    const showtime = {
        pricing: [
            { seatTypeId: normal, price: 80000 },
            { seatTypeId: vip, price: 120000 }
        ]
    };

    assert.equal(calculateSubtotal(showtime, room, ['A1', 'A2']), 200000);
    assert.throws(() => calculateSubtotal(showtime, room, ['A3']), { statusCode: 400 });
    assert.throws(() => calculateSubtotal(showtime, room, ['Z9']), { statusCode: 400 });
});

test('slug phim hỗ trợ tiếng Việt', () => {
    assert.equal(Movie.slugify('Lật Mặt 7: Một Điều Ước'), 'lat-mat-7-mot-dieu-uoc');
    assert.equal(Movie.slugify('Đào, Phở và Piano'), 'dao-pho-va-piano');
});
