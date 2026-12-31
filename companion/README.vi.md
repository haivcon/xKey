# Tự vận hành xKey Companion

[English](README.md) · [Mã giao diện](../src/companion/) · [Giao thức dùng chung](../src/features/pq/) · [Hợp đồng](../contracts/)

Companion là trang web tĩnh hoạt động trực tuyến. Trang đọc X Layer Mainnet (196), trao đổi gói công khai với xKey ngoại tuyến và chuyển yêu cầu giao dịch sang Ví OKX. Bạn có thể chạy trang trên tên miền riêng mà không cần máy chủ tài khoản xKey, khóa ký Android hay API key riêng. Bản tự dựng vẫn sử dụng RPC công khai và Factory đã triển khai trên X Layer. Việc đổi nơi đặt web không thay đổi quyền kiểm soát ví.

## Chạy thử

Dùng Node.js 22 và npm. Tải toàn bộ dự án để có đủ mã giao thức, giao diện, bản dịch và tệp khóa phiên bản thư viện.

```sh
git clone https://github.com/haivcon/xKey.git
cd xKey
npm ci
npm run build:companion
npm run preview:companion
```

Mở địa chỉ mà lệnh cuối hiển thị với đường dẫn `/companion/`, thường là `http://127.0.0.1:4173/companion/`. Nhấn Ctrl+C để dừng. Sau khi build, chạy `npx playwright install chromium` rồi `npm run test:companion` để kiểm thử bằng ví và RPC mô phỏng.

## Đưa lên tên miền riêng

1. Đặt **nội dung** của `companion/dist/` tại `https://ten-mien.example/companion/`. Kiểm tra đường dẫn `/companion/index.html` và `/companion/assets/`. Ưu tiên đường dẫn này trước quy tắc chuyển về trang chủ.
2. Dùng HTTPS. Giữ CSP trong [index.html](index.html). Nếu dùng camera, cho phép trên đường dẫn Companion với `Permissions-Policy: camera=(self)`. Bạn cũng có thể nhập tệp JSON công khai. Khi cập nhật, thay HTML và các tệp tài nguyên đúng phiên bản cùng nhau, tránh lưu HTML cũ quá lâu.
3. Thử trên điện thoại, mở **Dùng thử** và kiểm tra biên nhận tại `/companion/?tx=0x…` với mã giao dịch đủ 32 byte. Thêm `#vi` hoặc `#en` ở cuối để chọn ngôn ngữ khi mở. Xem biên nhận không cần kết nối ví. Gửi giao dịch thật cần Ví OKX.
4. Chỉ công khai tệp tĩnh đã build. Đặt kho mã nguồn, tệp môi trường, khóa ký và bản sao lưu ngoài thư mục phục vụ web. Không lưu bí mật trong biến `VITE_*`.

### Nếu muốn chạy cả web xKey

APK xKey có thể dùng trực tiếp với Companion tự dựng. Nếu cần cả web quản lý ví, hãy build riêng bằng cặp khóa RSA của bạn qua `XKEY_INTEGRITY_PUBLIC_KEY_PEM` và `XKEY_INTEGRITY_PRIVATE_KEY_PEM` (khóa công khai SPKI, khóa riêng PKCS#8, RSA từ 2048 bit). Giữ khóa riêng trong môi trường build được bảo vệ. Dùng cặp khóa riêng cho việc ký kiểm tra toàn vẹn web, tuyệt đối không dùng khóa ví hoặc khóa ký Android. Xem [cấu hình](../vite.config.ts) và [ví dụ tạo khóa tạm để kiểm thử](../.github/workflows/ci.yml).

Đặt `VITE_XKEY_COMPANION=true` trước khi chạy `npm run build` để hiện nút Companion trên tên miền riêng. Phục vụ nội dung `dist/` ở `/` và giữ riêng đường dẫn `/companion/`. Nút này mở trang cùng tên miền. Hai đường dẫn cùng nguồn có chung quyền truy cập bộ nhớ trình duyệt, vì vậy chỉ chạy mã tin cậy tại đó. Muốn tách biệt hơn, hãy đặt Companion ở một nguồn khác và mở trực tiếp. Không nhập kho ví thật trên trình duyệt trực tuyến để thử web.

## Dùng ví hợp đồng

- Sao lưu riêng từng khóa hậu lượng tử bằng tệp V5 đã mã hóa và lưu dấu vân tay ở nơi khác. Cụm từ khôi phục thông thường hoặc bản V4 không khôi phục được khóa này.
- Tạo QR chứng minh sở hữu trên xKey ngoại tuyến. Nhập bằng chứng công khai vào Companion, đối chiếu địa chỉ dự đoán trên hai máy và xác nhận kích hoạt bằng OKX. Kiểm tra biên nhận, trạng thái triển khai và khóa đang kiểm soát ví.
- Dùng **địa chỉ hợp đồng tài khoản** để nhận tài sản trên X Layer. Không gửi tiền vào Factory. Khóa hậu lượng tử trên máy ngoại tuyến ký lệnh chi tiền. Ví OKX phát lệnh và trả gas. Nếu đổi ví trả gas, hãy tạo và ký lại yêu cầu.
- Khi gửi, vào **Tạo giao dịch**, nhập địa chỉ tài khoản, đồng bộ trạng thái rồi tạo lệnh được hỗ trợ. Kiểm tra và ký trên xKey ngoại tuyến. Trở lại **Xác minh gói**, nhập gói đã ký, kiểm tra mô phỏng và xác nhận trên OKX. QR trạng thái không cấp quyền chi tiền.

Tính năng còn thử nghiệm, chưa được kiểm toán độc lập. Xem [cấu hình RPC](../src/companion/network.ts), [Factory và giao thức](../src/features/pq/v2.ts) và [các lệnh được hỗ trợ](../contracts/XKeyAccount.sol). Nếu thay máy chủ RPC, bạn cần cập nhật CSP tương ứng. Dùng mạng mặc định không cần triển khai lại hợp đồng.
