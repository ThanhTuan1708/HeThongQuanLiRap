# 🎬 Hệ Thống Quản Lý Rạp Chiếu Phim

Ứng dụng đặt vé xem phim gồm:

- **Backend**: Node.js + Express 5 + MongoDB (Mongoose), REST API tại `/api/v1`
- **Frontend**: React 19 + Vite + React Router (thư mục `frontend/`)

Tính năng chính: xem phim / lịch chiếu, chọn ghế theo thời gian thực (giữ ghế có thời hạn), giỏ hàng nhiều đơn, mã khuyến mãi, thanh toán (cổng giả lập VNPay / MoMo / ZaloPay), vé điện tử có QR, check-in vé, trang quản trị (phim, rạp, phòng, loại ghế, suất chiếu, khuyến mãi, doanh thu).

---

## 1. Chạy nhanh bằng Docker

```powershell
Copy-Item .env.example .env
# Mở file .env và điền JWT_SECRET (bắt buộc)
docker compose up --build
docker compose exec backend npm run seed
```

- Frontend: http://127.0.0.1:5173
- API: http://127.0.0.1:3000/api/v1
- Health check: http://127.0.0.1:3000/health

Chi tiết xem [DOCKER.md](DOCKER.md).

## 2. Chạy thủ công (không Docker)

Yêu cầu: Node.js ≥ 20, MongoDB ≥ 6 đang chạy.

```powershell
# Backend
Copy-Item .env.example .env   # rồi điền JWT_SECRET
npm install
npm run seed                  # tạo dữ liệu mẫu
npm run dev                   # chạy có tự reload (hoặc: npm start)

# Frontend (cửa sổ khác)
cd frontend
npm install
npm run dev
```

Tạo `JWT_SECRET` ngẫu nhiên:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Tài khoản mẫu (sau khi seed)

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Admin | admin@rapchieuphim.com | admin123456 |
| User | user@gmail.com | user123456 |

> ⚠️ Đây là tài khoản demo, **đổi hoặc xóa** trước khi triển khai thật.

## 3. Các lệnh

| Lệnh | Mô tả |
|---|---|
| `npm start` | Chạy API |
| `npm run dev` | Chạy API, tự reload khi sửa code |
| `npm test` | Chạy unit test (không cần MongoDB) |
| `npm run seed` | Tạo dữ liệu mẫu (xóa User & Promotion cũ) |
| `npm run sync:movies` | Đồng bộ phim từ TMDB (cần `TMDB_API_KEY`) |
| `npm run sync:promotions` | Đồng bộ rạp & khuyến mãi mẫu |
| `npm run cleanup` | Xóa booking/vé mồ côi (phim đã bị xóa) |

## 4. Cấu hình (`.env`)

Xem đầy đủ trong [.env.example](.env.example). Các biến quan trọng:

| Biến | Ý nghĩa |
|---|---|
| `MONGO_URI` | Chuỗi kết nối MongoDB (bắt buộc) |
| `JWT_SECRET` | Khóa ký JWT (bắt buộc, chuỗi dài ngẫu nhiên) |
| `CORS_ORIGIN` | Các origin được gọi API, cách nhau bởi dấu phẩy |
| `FRONTEND_URL` | URL frontend để cổng thanh toán redirect về |
| `PAYMENT_MOCK_ENABLED` | Bật cổng thanh toán giả lập (mặc định bật khi không phải production) |
| `PAYMENT_WEBHOOK_SECRET` | Khóa xác thực chữ ký webhook thanh toán |
| `SEAT_LOCK_MINUTES` / `BOOKING_HOLD_MINUTES` | Thời gian giữ ghế / chờ thanh toán |
| `MAX_SEATS_PER_BOOKING` | Số ghế tối đa mỗi lần đặt |
| `SHOWTIME_BUFFER_MINUTES` | Khoảng nghỉ tối thiểu giữa 2 suất trong cùng phòng |

## 5. Luồng đặt vé

```
Chọn ghế ──► POST /showtimes/:id/seat-locks   (giữ ghế)
         ──► POST /bookings                   (tạo đơn, chờ thanh toán BOOKING_HOLD_MINUTES phút)
         ──► PATCH /bookings/:id/promotion    (tùy chọn: áp mã giảm giá)
         ──► POST /payments/create            (tạo giao dịch, nhận paymentUrl)
         ──► Cổng thanh toán ──► webhook / redirect ──► booking = paid, phát hành vé + QR
```

- Đơn quá hạn thanh toán được job nền tự chuyển sang `expired`, trả lại ghế và lượt dùng mã giảm giá.
- Webhook thanh toán (`POST /api/v1/payments/webhook/:provider`) bắt buộc header
  `x-signature = HMAC-SHA256(rawBody, PAYMENT_WEBHOOK_SECRET)` dạng hex. Khi tích hợp cổng thật
  (VNPay/MoMo/ZaloPay), thay hàm `verifyWebhookSignature` trong
  `controllers/payment.controller.js` bằng thuật toán ký của cổng đó.

## 6. Cấu trúc thư mục

```
├── app.js                 # Khởi tạo Express, middleware bảo mật, routes
├── config/                # Kết nối DB, cấu hình nghiệp vụ đặt vé
├── controllers/           # Xử lý request
├── middleware/            # Xác thực JWT, phân quyền, validate, xử lý lỗi
├── models/                # Mongoose schema
├── routes/                # Định nghĩa route /api/v1/*
├── services/              # Logic nghiệp vụ dùng chung (giữ ghế, tính tiền, khuyến mãi, hết hạn đơn)
├── utils/                 # Hàm tiện ích (phân trang, múi giờ, response)
├── tests/                 # Unit test (node:test)
├── public/posters/        # Ảnh poster tĩnh
└── frontend/              # Ứng dụng React
```

## 7. API chính

| Method | Endpoint | Quyền |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | Công khai |
| GET | `/auth/me` | Đăng nhập |
| GET | `/movies`, `/movies/:id` | Công khai |
| GET | `/cinemas`, `/rooms`, `/seat-types` | Công khai |
| GET | `/showtimes?movieId=&cinemaId=&date=YYYY-MM-DD&upcoming=true` | Công khai |
| GET | `/showtimes/:id/seats` | Công khai |
| POST/DELETE | `/showtimes/:id/seat-locks` | Đăng nhập |
| POST | `/bookings` · GET `/bookings/my` · PATCH `/bookings/:id/cancel` | Đăng nhập |
| POST | `/payments/create` | Đăng nhập |
| GET | `/tickets/booking/:bookingId` | Chủ đơn / Admin |
| POST | `/tickets/:id/check-in` | Admin |
| * | `/movies`, `/cinemas`, `/rooms`, `/seat-types`, `/showtimes`, `/promotions` (POST/PUT/DELETE) | Admin |
| GET | `/admin/dashboard`, `/admin/bookings`, `/admin/payments`, `/admin/revenue`, `/admin/showtimes/report` | Admin |
