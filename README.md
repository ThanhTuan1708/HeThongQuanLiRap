# 🎬 CinemaMAX — Hệ Thống Quản Lý Rạp Chiếu Phim

Ứng dụng web đặt vé xem phim trực tuyến và quản trị rạp chiếu phim: khách hàng xem lịch chiếu, chọn ghế theo thời gian thực, áp mã giảm giá, thanh toán và nhận vé điện tử có mã QR; quản trị viên quản lý phim, rạp, phòng chiếu, suất chiếu, khuyến mãi, check-in vé và theo dõi doanh thu.

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%209-47A248?logo=mongodb&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

---

## 📑 Mục lục

1. [Tính năng](#-tính-năng)
2. [Công nghệ](#-công-nghệ)
3. [Kiến trúc](#-kiến-trúc)
4. [Bắt đầu nhanh với Docker](#-bắt-đầu-nhanh-với-docker)
5. [Chạy thủ công (không Docker)](#-chạy-thủ-công-không-docker)
6. [Tài khoản mẫu](#-tài-khoản-mẫu)
7. [Các lệnh / script](#-các-lệnh--script)
8. [Cấu hình môi trường](#-cấu-hình-môi-trường-env)
9. [Luồng đặt vé & thanh toán](#-luồng-đặt-vé--thanh-toán)
10. [Các trang giao diện](#-các-trang-giao-diện)
11. [API](#-api)
12. [Cơ sở dữ liệu](#-cơ-sở-dữ-liệu)
13. [Cấu trúc thư mục](#-cấu-trúc-thư-mục)
14. [Kiểm thử](#-kiểm-thử)
15. [Bảo mật](#-bảo-mật)
16. [Xử lý sự cố](#-xử-lý-sự-cố)
17. [Đóng góp](#-đóng-góp)

---

## ✨ Tính năng

### 👤 Khách hàng
- Đăng ký / đăng nhập (JWT), cập nhật hồ sơ cá nhân
- Xem phim **đang chiếu**, **sắp chiếu**, chi tiết phim và lịch chiếu theo rạp
- **Mua vé nhanh**: lọc theo ngày → rạp → phim → suất chiếu (theo giờ Việt Nam)
- **Sơ đồ ghế thời gian thực**: ghế thường / VIP / sweetbox, ghế đang giữ, ghế đã bán (tự làm mới mỗi 10 giây)
- **Giữ ghế có thời hạn** (mặc định 10 phút), tối đa 8 ghế/lần đặt
- **Giỏ hàng** nhiều đơn, thanh toán gộp một lần
- **Mã khuyến mãi**: giảm theo % hoặc số tiền, giới hạn lượt dùng, đơn tối thiểu, áp dụng theo phim/rạp
- **Thanh toán** qua VNPay / MoMo / ZaloPay (cổng giả lập cho môi trường demo)
- **Vé điện tử có mã QR**, tải vé về máy, xem lịch sử đặt vé
- Trang tĩnh: Điều khoản, Chính sách bảo mật, FAQ, Liên hệ

### 🛠️ Quản trị viên
- Dashboard: số phim, suất chiếu, đơn đã thanh toán, vé đã bán, **doanh thu tổng / hôm nay**
- Quản lý **phim, chi nhánh rạp, phòng chiếu, loại ghế, suất chiếu, khuyến mãi** (ẩn/khôi phục)
- **Chống trùng lịch phòng** khi tạo/sửa suất chiếu (có thời gian dọn phòng), tự tính giờ kết thúc theo thời lượng phim
- Danh sách đơn đặt vé & giao dịch, lọc theo trạng thái / rạp / thời gian
- **Báo cáo doanh thu** theo ngày / tuần / tháng, theo từng rạp
- **Báo cáo tỉ lệ lấp đầy** từng suất chiếu
- **Check-in vé** bằng mã QR / mã vé

### ⚙️ Hệ thống
- Job nền tự chuyển đơn quá hạn thanh toán sang `expired`, trả lại ghế và lượt dùng mã giảm giá
- Đồng bộ phim thật từ **TMDB**
- Health check `/health`, giới hạn request, header bảo mật

---

## 🧰 Công nghệ

| Thành phần | Công nghệ |
|---|---|
| Backend | Node.js, Express 5, Mongoose 9, JWT, bcryptjs, express-validator, helmet, express-rate-limit |
| Frontend | React 19, React Router 7, Axios, Vite 8, lucide-react |
| Cơ sở dữ liệu | MongoDB 6+ |
| Triển khai | Docker, Docker Compose |
| Kiểm thử | `node:test` (unit test) |

---

## 🏗️ Kiến trúc

```
┌──────────────────────┐   HTTP/JSON (JWT)   ┌──────────────────────────────┐        ┌───────────┐
│  Frontend (React)    │ ──────────────────► │  Backend API (Express)       │ ─────► │  MongoDB  │
│  Vite · :5173        │ ◄────────────────── │  /api/v1 · :3000             │ ◄───── │  :27017   │
└──────────────────────┘                     │  routes → controllers        │        └───────────┘
                                             │        → services → models   │
           Cổng thanh toán ── webhook ─────► │  job nền: hết hạn đơn        │
           (VNPay/MoMo/ZaloPay)              └──────────────────────────────┘
```

---

## 🐳 Bắt đầu nhanh với Docker

Yêu cầu: Docker Desktop.

```powershell
Copy-Item .env.example .env
```

Mở `.env` và điền `JWT_SECRET` (bắt buộc). Tạo chuỗi ngẫu nhiên bằng:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Khởi động và tạo dữ liệu mẫu:

```powershell
docker compose up -d --build
```

```powershell
docker compose exec backend npm run seed
```

| Dịch vụ | Địa chỉ |
|---|---|
| Frontend | http://127.0.0.1:5173 |
| API | http://127.0.0.1:3000/api/v1 |
| Health check | http://127.0.0.1:3000/health |
| MongoDB (từ máy host) | mongodb://127.0.0.1:27018/QuanLiRapChieuPhim |

> MongoDB trong Docker dùng cổng **27018** trên máy host để không trùng với MongoDB cài sẵn (27017). Đổi bằng `MONGO_HOST_PORT` trong `.env`.

Dừng hệ thống: `docker compose down` (thêm `-v` nếu muốn xóa luôn dữ liệu). Xem thêm [DOCKER.md](DOCKER.md).

---

## 💻 Chạy thủ công (không Docker)

Yêu cầu: **Node.js ≥ 20**, **MongoDB ≥ 6** đang chạy ở `127.0.0.1:27017`.

**Backend** (thư mục gốc):

```powershell
Copy-Item .env.example .env
```

```powershell
npm install
```

```powershell
npm run seed
```

```powershell
npm run dev
```

**Frontend** (mở cửa sổ terminal khác):

```powershell
cd frontend
```

```powershell
npm install
```

```powershell
npm run dev
```

Frontend gọi API theo biến `VITE_API_BASE_URL` (mặc định `http://127.0.0.1:3000/api/v1`). Muốn đổi, tạo file `frontend/.env.local`:

```
VITE_API_BASE_URL=http://127.0.0.1:3000/api/v1
```

---

## 🔑 Tài khoản mẫu

Sau khi chạy `npm run seed`:

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Admin | admin@rapchieuphim.com | admin123456 |
| User | user@gmail.com | user123456 |

Seed còn tạo thêm 12 tài khoản người dùng khác (in ra màn hình khi chạy), 8 phim, 2 rạp, các phòng chiếu và lịch chiếu cả năm 2026.

> ⚠️ Đây là tài khoản demo — **đổi mật khẩu hoặc xóa** trước khi triển khai thật.

---

## 📜 Các lệnh / script

**Backend** (chạy ở thư mục gốc):

| Lệnh | Mô tả |
|---|---|
| `npm start` | Chạy API |
| `npm run dev` | Chạy API, tự khởi động lại khi sửa code |
| `npm test` | Chạy unit test (không cần MongoDB) |
| `npm run seed` | Tạo dữ liệu mẫu (⚠️ xóa toàn bộ User và Promotion hiện có) |
| `npm run sync:movies` | Đồng bộ phim đang chiếu / sắp chiếu từ TMDB, tự tạo lịch chiếu (cần `TMDB_API_KEY`) |
| `npm run sync:promotions` | Đồng bộ rạp và khuyến mãi mẫu |
| `npm run cleanup` | Xóa đơn đặt vé và vé "mồ côi" (phim đã bị xóa) |
| `node checkImages.js` | Kiểm tra poster phim nào bị lỗi link ảnh |
| `node remove_broken_movies.js` | ⚠️ Xóa phim không có poster |
| `node delete_4_movies.js` | ⚠️ Xóa 4 phim mẫu cố định theo tên |

**Frontend** (chạy trong `frontend/`):

| Lệnh | Mô tả |
|---|---|
| `npm run dev` | Chạy dev server (http://localhost:5173) |
| `npm run build` | Build bản production vào `frontend/dist` |
| `npm run lint` | Kiểm tra code bằng ESLint |
| `npm run preview` | Xem thử bản build |

---

## 🔧 Cấu hình môi trường (`.env`)

Đầy đủ trong [.env.example](.env.example).

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `JWT_SECRET` | — | **Bắt buộc.** Khóa ký JWT, chuỗi dài ngẫu nhiên |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/QuanLiRapChieuPhim` | Chuỗi kết nối MongoDB |
| `PORT` | `3000` | Cổng API |
| `NODE_ENV` | `development` | `production` sẽ ẩn chi tiết lỗi 500 và tắt cổng thanh toán giả lập |
| `JWT_EXPIRES_IN` | `7d` | Thời hạn token |
| `FRONTEND_URL` | `http://127.0.0.1:5173` | Nơi cổng thanh toán redirect về |
| `CORS_ORIGIN` | *(trống = tất cả)* | Các origin được gọi API, cách nhau bởi dấu phẩy |
| `TRUST_PROXY` | — | Đặt `true` khi chạy sau nginx / reverse proxy |
| `RATE_LIMIT_MAX` / `AUTH_RATE_LIMIT_MAX` | `1000` / `20` | Số request tối đa mỗi IP / 15 phút (chung / đăng nhập-đăng ký) |
| `PAYMENT_MOCK_ENABLED` | bật khi không phải production | Cổng thanh toán giả lập |
| `PAYMENT_WEBHOOK_SECRET` | — | Khóa xác thực chữ ký webhook thanh toán |
| `SEAT_LOCK_MINUTES` | `10` | Thời gian giữ ghế |
| `BOOKING_HOLD_MINUTES` | `10` | Thời gian chờ thanh toán của 1 đơn |
| `MAX_SEATS_PER_BOOKING` | `8` | Số ghế tối đa mỗi lần đặt |
| `STOP_SELLING_BEFORE_MINUTES` | `0` | Ngừng bán vé trước giờ chiếu bao nhiêu phút |
| `SHOWTIME_BUFFER_MINUTES` | `15` | Khoảng nghỉ tối thiểu giữa 2 suất trong cùng phòng |
| `APP_TZ_OFFSET` / `APP_TIMEZONE` | `+07:00` / `Asia/Ho_Chi_Minh` | Múi giờ dùng để lọc theo ngày và thống kê |
| `TMDB_API_KEY` | — | Key TMDB cho `sync:movies` ([đăng ký miễn phí](https://www.themoviedb.org/settings/api)) |
| `MONGO_HOST_PORT` | `27018` | Cổng MongoDB của Docker trên máy host |

> 🔒 **Không commit file `.env`** (đã có trong `.gitignore`).

---

## 🎟️ Luồng đặt vé & thanh toán

```
 Chọn ghế ─► POST /showtimes/:id/seat-locks ─► POST /bookings ─► (PATCH /bookings/:id/promotion)
                     giữ ghế                     tạo đơn               áp mã giảm giá (tùy chọn)
                                                    │
                                                    ▼
                                     POST /payments/create  →  paymentUrl
                                                    │
                                Cổng thanh toán ─► webhook / redirect
                                                    │
                                                    ▼
                                  Đơn = paid, phát hành vé + mã QR
```

**Trạng thái đơn (booking):**

```
                 ┌──────────── thanh toán thành công ──────────► paid
 pending_payment ┼──────────── người dùng hủy / thanh toán lỗi ─► cancelled
                 └──────────── quá BOOKING_HOLD_MINUTES ────────► expired   (job nền, mỗi phút)
```

Khi đơn bị hủy hoặc hết hạn: ghế được trả lại và lượt dùng mã giảm giá được hoàn lại.

### Webhook thanh toán

`POST /api/v1/payments/webhook/:provider` chỉ được chấp nhận khi có header
`x-signature` = **HMAC-SHA256(raw body, `PAYMENT_WEBHOOK_SECRET`)** dạng hex. Ví dụ tạo chữ ký:

```js
const crypto = require('crypto');
const body = JSON.stringify({ orderId: '<paymentId>', resultCode: 0, transactionId: 'TX123' });
const signature = crypto.createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET).update(body).digest('hex');
```

Webhook xử lý **idempotent** (gửi lại nhiều lần không phát hành vé trùng). Khi tích hợp cổng thật, thay hàm `verifyWebhookSignature` trong [controllers/payment.controller.js](controllers/payment.controller.js) bằng thuật toán ký của VNPay / MoMo / ZaloPay.

---

## 🖥️ Các trang giao diện

| Đường dẫn | Trang | Quyền |
|---|---|---|
| `/` | Phim đang chiếu | Công khai |
| `/coming-soon` | Phim sắp chiếu | Công khai |
| `/movie/:movieId` | Chi tiết phim + lịch chiếu | Công khai |
| `/ticketing` | Mua vé nhanh | Công khai |
| `/cinemas` | Danh sách rạp | Công khai |
| `/promotions` | Khuyến mãi | Công khai |
| `/terms`, `/privacy`, `/faq`, `/contact` | Trang thông tin | Công khai |
| `/login`, `/register` | Đăng nhập / đăng ký | Công khai |
| `/profile` | Hồ sơ, lịch sử đặt vé, vé QR | Đã đăng nhập |
| `/booking/:showtimeId` | Chọn ghế | Khách hàng |
| `/cart` | Giỏ hàng | Khách hàng |
| `/checkout/:bookingId` | Thanh toán / vé sau khi mua | Khách hàng |
| `/admin` | Trang quản trị | Admin |

---

## 🔌 API

Base URL: `/api/v1`. Các route cần đăng nhập gửi header `Authorization: Bearer <accessToken>`.

Response thống nhất:

```json
{ "success": true, "message": "OK", "data": { } }
{ "success": false, "message": "Mô tả lỗi", "errors": [{ "field": "email", "message": "Email không hợp lệ" }] }
```

| Method | Endpoint | Quyền | Mô tả |
|---|---|---|---|
| POST | `/auth/register` | Công khai | Đăng ký |
| POST | `/auth/login` | Công khai | Đăng nhập, trả `accessToken` |
| GET | `/auth/me` | Đăng nhập | Thông tin tài khoản |
| GET/PUT | `/users/profile` | Đăng nhập | Xem / cập nhật hồ sơ |
| GET | `/movies?search=&status=&genre=&page=&limit=` | Công khai | Danh sách phim (limit tối đa 100) |
| GET | `/movies/:id` | Công khai | Chi tiết phim |
| GET | `/cinemas?city=&status=` | Công khai | Danh sách rạp |
| GET | `/rooms?cinemaId=` · `/seat-types` | Công khai | Phòng chiếu · loại ghế |
| GET | `/showtimes?movieId=&cinemaId=&date=YYYY-MM-DD&upcoming=true` | Công khai | Lịch chiếu (ẩn suất đã hủy; admin thêm `includeCancelled=true`) |
| GET | `/showtimes/:id/seats` | Công khai | Sơ đồ ghế + trạng thái từng ghế |
| POST / DELETE | `/showtimes/:id/seat-locks` | Đăng nhập | Giữ / bỏ giữ ghế `{ seatCodes: ["A1","A2"] }` |
| POST | `/bookings` | Đăng nhập | Tạo đơn `{ showtimeId, seatCodes, promotionCode? }` |
| GET | `/bookings/my` · `/bookings/:id` | Đăng nhập | Đơn của tôi · chi tiết đơn |
| PATCH | `/bookings/:id/promotion` | Chủ đơn | Áp / gỡ mã giảm giá |
| PATCH | `/bookings/:id/cancel` | Chủ đơn | Hủy đơn chưa thanh toán |
| GET | `/promotions` · `/promotions/validate?code=` | Công khai · Đăng nhập | Khuyến mãi · kiểm tra mã |
| POST | `/payments/create` | Chủ đơn | Tạo giao dịch `{ bookingIds, provider }` |
| POST | `/payments/webhook/:provider` | Cổng thanh toán | Webhook (cần chữ ký) |
| GET | `/tickets/booking/:bookingId` · `/tickets/:id` | Chủ đơn / Admin | Vé của đơn · chi tiết vé |
| POST | `/tickets/:id/check-in` | Admin | Check-in vé (có thể gửi `{ qrCode }`) |
| POST / PUT / DELETE | `/movies`, `/cinemas`, `/rooms`, `/seat-types`, `/showtimes`, `/promotions` | Admin | Quản lý dữ liệu (DELETE = ẩn mềm) |
| GET | `/admin/dashboard` | Admin | Thống kê tổng quan |
| GET | `/admin/bookings?status=&cinemaId=&dateFrom=&dateTo=` | Admin | Danh sách đơn |
| GET | `/admin/payments?status=&provider=` | Admin | Danh sách giao dịch |
| GET | `/admin/revenue?groupBy=day\|week\|month&cinemaId=` | Admin | Doanh thu |
| GET | `/admin/showtimes/report` | Admin | Tỉ lệ lấp đầy suất chiếu |

---

## 🗄️ Cơ sở dữ liệu

Sơ đồ quan hệ: mở [database_diagram.html](database_diagram.html) bằng trình duyệt.

| Collection | Nội dung |
|---|---|
| `users` | Tài khoản (role `user` / `admin`), mật khẩu đã hash bcrypt |
| `movies` | Phim, thể loại, thời lượng, độ tuổi, trạng thái chiếu |
| `cinemas` | Chi nhánh rạp, địa chỉ, tọa độ |
| `rooms` | Phòng chiếu và sơ đồ ghế (`seatLayout`) |
| `seattypes` | Loại ghế: thường / VIP / sweetbox |
| `showtimes` | Suất chiếu, giá vé theo loại ghế |
| `seatlocks` | Ghế đang được giữ (tự xóa khi hết hạn — TTL index) |
| `bookings` | Đơn đặt vé |
| `tickets` | Vé đã phát hành, mã QR, trạng thái check-in |
| `promotions` · `promotionusages` | Mã khuyến mãi · lịch sử dùng mã |
| `payments` · `paymentevents` · `refunds` | Giao dịch · nhật ký webhook · hoàn tiền |

---

## 📁 Cấu trúc thư mục

```
├── app.js                   # Khởi tạo Express: bảo mật, rate limit, routes, health check
├── config/
│   ├── db.js                # Kết nối MongoDB + gỡ index cũ
│   └── booking.js           # Tham số nghiệp vụ đặt vé
├── controllers/             # Xử lý request cho từng nhóm API
├── middleware/              # Xác thực JWT, phân quyền, validate, xử lý lỗi
├── models/                  # Mongoose schema
├── routes/                  # Khai báo route /api/v1/*
├── services/
│   └── booking.service.js   # Giữ ghế, tính tiền, khuyến mãi, hết hạn đơn
├── utils/                   # Phân trang, múi giờ, chuẩn response
├── tests/                   # Unit test (node:test)
├── public/posters/          # Ảnh poster tĩnh
├── seed.js · syncMovies.js · syncCinemaPromotion.js · cleanup.js   # Script dữ liệu
├── docker-compose.yml · Dockerfile · DOCKER.md
├── database_diagram.html    # Sơ đồ ER
└── frontend/                # Ứng dụng React (xem frontend/README.md)
```

---

## 🧪 Kiểm thử

```powershell
npm test
```

Unit test (không cần MongoDB) kiểm tra: phân trang, escape regex, lọc ngày theo giờ Việt Nam, chuẩn hóa mã ghế, tính tiền theo loại ghế, tạo slug phim tiếng Việt.

Kiểm tra frontend:

```powershell
npm --prefix frontend run lint
```

```powershell
npm --prefix frontend run build
```

---

## 🔒 Bảo mật

- Mật khẩu hash bằng **bcrypt**; JWT ký bằng `JWT_SECRET` (server không chạy nếu thiếu)
- **helmet** (header bảo mật), **rate limit** chống dò mật khẩu, CORS cấu hình được
- Validate input, escape regex tìm kiếm, giới hạn kích thước body (100 KB)
- Webhook thanh toán xác thực **chữ ký HMAC**; xử lý thanh toán nguyên tử, không phát hành vé trùng
- Trạng thái thanh toán chỉ lấy từ server, không tin tham số trên URL
- Lỗi 500 không lộ chi tiết khi `NODE_ENV=production`; container backend chạy bằng user không phải root
- Secret (JWT, TMDB key) chỉ nằm trong `.env`, không commit lên Git

---

## 🩺 Xử lý sự cố

<details>
<summary><b>Server báo "Thiếu biến môi trường: JWT_SECRET"</b></summary>

Chưa tạo file `.env` hoặc chưa điền `JWT_SECRET`. Xem mục [Cấu hình môi trường](#-cấu-hình-môi-trường-env).
</details>

<details>
<summary><b>Docker: "Conflict. The container name "/cinema-mongo" is already in use"</b></summary>

Máy còn container cùng tên từ một bản project khác. Xóa container cũ (dữ liệu trong volume vẫn được giữ):

```powershell
docker rm cinema-mongo cinema-backend cinema-frontend
```
</details>

<details>
<summary><b>Docker: lỗi "port is already allocated" ở cổng 27017 / 3000 / 5173</b></summary>

Cổng đang bị chương trình khác dùng (ví dụ MongoDB cài sẵn). Với MongoDB, đổi `MONGO_HOST_PORT` trong `.env`; với 3000/5173, tắt chương trình đang dùng cổng đó.
</details>

<details>
<summary><b>Docker Desktop không khởi động: "...dockerInference / engine.sock: The file cannot be accessed by the system"</b></summary>

Docker Desktop tắt không sạch để lại file socket hỏng. Tắt hẳn Docker Desktop, rồi đổi tên thư mục chứa file đó (Docker sẽ tự tạo lại):

```powershell
Rename-Item "$env:LOCALAPPDATA\Docker\run" "run.bak"
```

```powershell
Rename-Item "$env:LOCALAPPDATA\docker-secrets-engine" "docker-secrets-engine.bak"
```

Sau đó mở lại Docker Desktop. **Không** chọn "Reset to factory defaults" (sẽ xóa toàn bộ image, container, volume).
</details>

<details>
<summary><b>Frontend báo "Không kết nối được máy chủ"</b></summary>

Kiểm tra backend đã chạy (`http://127.0.0.1:3000/health`), `VITE_API_BASE_URL` đúng địa chỉ, và nếu có đặt `CORS_ORIGIN` thì phải chứa địa chỉ frontend.
</details>

<details>
<summary><b>Không thấy suất chiếu nào</b></summary>

Dữ liệu seed chỉ có lịch chiếu năm 2026 vào các ngày lẻ trong tháng; suất đã chiếu và suất bị hủy được ẩn. Chạy `npm run sync:movies` để tạo lịch chiếu mới từ TMDB.
</details>

<details>
<summary><b><code>npm run sync:movies</code> báo thiếu TMDB_API_KEY</b></summary>

Đăng ký key miễn phí tại https://www.themoviedb.org/settings/api và thêm `TMDB_API_KEY=...` vào `.env`.
</details>

---

## 🤝 Đóng góp

1. Tạo nhánh mới từ `main`: `git checkout -b feature/ten-tinh-nang`
2. Code, chạy `npm test` và `npm --prefix frontend run lint` trước khi commit
3. Push nhánh và tạo Pull Request vào `main`
4. Không commit `.env`, `node_modules/`, `frontend/dist/`
