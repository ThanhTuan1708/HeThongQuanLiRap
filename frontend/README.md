# CinemaMAX — Frontend

Giao diện web đặt vé xem phim, viết bằng **React 19 + Vite 8 + React Router 7**. Tài liệu đầy đủ của dự án xem tại [README gốc](../README.md).

## Chạy dev

Cần backend đang chạy ở `http://127.0.0.1:3000` (xem README gốc).

```powershell
npm install
```

```powershell
npm run dev
```

Mở http://localhost:5173.

## Cấu hình

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `VITE_API_BASE_URL` | `http://127.0.0.1:3000/api/v1` | Địa chỉ API backend |

Đặt trong file `frontend/.env.local` (không commit). Với Docker, biến này được truyền lúc build qua `docker-compose.yml`.

## Lệnh

| Lệnh | Mô tả |
|---|---|
| `npm run dev` | Dev server có hot reload |
| `npm run build` | Build production vào `dist/` |
| `npm run preview` | Xem thử bản build |
| `npm run lint` | Kiểm tra code bằng ESLint |
| `node serve-dist.js` | Phục vụ thư mục `dist/` (dùng trong Docker, cổng `FRONTEND_PORT`, mặc định 5173) |

## Cấu trúc

```
src/
├── api/axios.js           # Axios instance: gắn JWT, chuẩn hóa lỗi, tự đăng xuất khi 401
├── context/
│   ├── AuthContext.jsx    # Trạng thái đăng nhập, phân quyền (useAuth)
│   └── CartContext.jsx    # Giỏ hàng = các đơn chờ thanh toán (useCart)
├── components/
│   ├── auth/              # ProtectedRoute, RoleRoute
│   ├── layout/            # Navbar, Footer, MainLayout
│   └── tickets/           # Mã QR vé
├── hooks/usePageTitle.js  # Đặt tiêu đề trang
├── utils/date.js          # Xử lý ngày theo giờ địa phương (không dùng toISOString)
└── pages/                 # Home, ComingSoon, MovieDetail, Ticketing, Booking, Cart,
                           # Checkout, Profile, AdminDashboard, Cinemas, Promotions,
                           # Login, Register, StaticPages (Terms, Privacy, FAQ, Contact)
```

## Ghi chú

- Token JWT lưu ở `localStorage`. Khi API trả 401, `axios.js` phát sự kiện `auth:unauthorized` và `AuthContext` sẽ đăng xuất.
- Ngày hiển thị và lọc lịch chiếu dùng giờ địa phương của trình duyệt (`utils/date.js`) để không bị lệch ngày trong khoảng 0h–7h.
- Trang Checkout chỉ coi đơn là đã thanh toán khi server trả trạng thái `paid`, không dựa vào tham số `?payment=success` trên URL.
