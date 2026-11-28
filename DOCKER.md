# Chạy dự án bằng Docker

## Chuẩn bị

Tạo file `.env` ở thư mục gốc từ file mẫu và điền `JWT_SECRET` (bắt buộc):

```powershell
Copy-Item .env.example .env
```

## Khởi động

```powershell
docker compose up --build
```

Sau khi chạy xong:

- Frontend: http://127.0.0.1:5173
- Backend: http://127.0.0.1:3000
- API base: http://127.0.0.1:3000/api/v1
- Health check: http://127.0.0.1:3000/health
- MongoDB: mongodb://127.0.0.1:27018/QuanLiRapChieuPhim (chỉ mở cho máy local; đổi cổng bằng `MONGO_HOST_PORT` trong `.env`)

## Seed dữ liệu mẫu

Chạy lệnh này sau khi các container đã khởi động:

```powershell
docker compose exec backend npm run seed
```

Đồng bộ phim thật từ TMDB (cần `TMDB_API_KEY` trong `.env`):

```powershell
docker compose exec backend npm run sync:movies
```

Tài khoản mẫu:

- Admin: admin@rapchieuphim.com / admin123456
- User: user@gmail.com / user123456

## Dừng hệ thống

```powershell
docker compose down
```

Nếu muốn xóa luôn dữ liệu MongoDB:

```powershell
docker compose down -v
```
