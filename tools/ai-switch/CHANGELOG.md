# Nhật ký thay đổi

Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/); phiên bản theo [SemVer](https://semver.org/lang/vi/). Mỗi bản phát hành bắt buộc có một mục ở đây (`npm run release:check` kiểm tra).

## Chưa phát hành

### Thêm
- Đưa file cài lên GitHub Releases từ CI (`npm run release:publish`), kèm `SHA256SUMS.txt`; thêm quy trình dựng macOS trong Codemagic.
- README: hướng dẫn cài từ trang Releases, không cần clone hay build.

## 0.2.0 - 2026-12-29

### Thêm
- Giao diện mới: thanh bên (Claude, Codex, Gemini, Đồng bộ, Cài đặt), mỗi tài khoản một dòng với một hành động chính, phần còn lại trong menu ⋯.
- Giao diện sáng, tối hoặc theo thiết bị; tiếng Việt và tiếng Anh.
- Gom tài khoản trùng và "Dọn bản trùng".
- Hạn đăng nhập thật của Claude Code (miễn phí, ngoại tuyến) và cảnh báo sắp hết hạn.
- Kiểm tra đăng nhập thật bằng một prompt "hi" (chỉ khi người dùng bấm), kèm "Kiểm tra tất cả".
- Đăng nhập tài khoản mới bằng một lần bấm (tự nhận ra, tự lưu); đăng nhập lại điền sẵn email.
- Nhật ký đã che token, email, thư mục người dùng; báo cáo chẩn đoán để gửi người hỗ trợ (Cài đặt → Báo cáo chẩn đoán).
- Cảnh báo khi lệnh `claude` thiếu hoặc là phiên bản chưa từng thử.
- Chỉ mở một cửa sổ (mở lần hai đưa cửa sổ đang có lên trước); phím tắt Ctrl+N, Ctrl+F.
- Kiểm tra khởi động bản đóng gói (`npm run smoke`) và kiểm tra phát hành (`npm run release:check`).

### Sửa
- Xoá profile và "Dọn bản trùng" không còn dừng nửa chừng để lại profile mất file đăng nhập.
- Bản đóng gói không còn chết ngay khi mở vì thiếu file trong gói cài.
- Thư mục tạm của health check được dọn có thử lại và quét lại khi khởi động.

### Thay đổi
- Bản cài đặt xoá mọi biến môi trường `AI_SWITCH_*` dùng để kiểm thử khi khởi động (trừ khi đặt `AI_SWITCH_ALLOW_TEST_HOOKS=1`).

## 0.1.0 - 2026-12-29

- Bản đầu: lưu, chuyển tài khoản Claude Code, Codex, Gemini CLI; đồng bộ giao diện giữa hai máy.
