# Kiểm tra trên máy Mac (dành cho người có Mac)

Chế độ thư mục riêng của Claude Code trên macOS **đã được viết dựa trên tài liệu và thử bằng CLI giả**, chưa chạy trên Mac thật. File này là danh sách để kiểm chứng. Gửi lại kết quả (đạt / hỏng + thông báo lỗi), **không gửi token hay nội dung thư mục `.claude`**.

## Cách cài
- Có sẵn file `.dmg` từ trang Releases (nếu đã có): mở, kéo vào Applications. macOS chặn vì chưa ký: chuột phải → **Mở**.
- Hoặc từ mã nguồn: `cd tools/ai-switch && npm ci && npm test && npm run dist:mac` (cần Node 20+ và Claude Code đã cài).

## Cần xác nhận (thứ tự quan trọng)
1. `claude --version` chạy được. Trong Terminal: `CLAUDE_CONFIG_DIR=$HOME/aisw-test claude auth status --json` in ra JSON có `"loggedIn": false` (không lỗi).
2. `CLAUDE_CONFIG_DIR=$HOME/aisw-test claude auth login` đăng nhập được; sau đó `auth status --json` có `loggedIn: true`, `email`, và `loginExpiresAt` (ghi lại **kiểu và đơn vị** của `loginExpiresAt`: số mili giây, giây hay chuỗi ngày). Ứng dụng đang giả định số mili giây, giây (nhỏ hơn 1e12) hoặc chuỗi ngày đều được.
3. Tài khoản Claude chính của máy (`claude` không đặt biến) **vẫn đăng nhập bình thường** sau bước 2. Nếu bị đăng xuất: báo ngay, đó là lỗi nghiêm trọng.
4. Trong Keychain Access tìm mục có chữ `Claude Code-credentials`: có **mục riêng** cho `aisw-test` (tên có hậu tố khác mục chính) hay dùng chung với tài khoản chính? Ghi lại.
5. Xoá thư mục thử: `CLAUDE_CONFIG_DIR=$HOME/aisw-test claude auth logout; rm -rf ~/aisw-test`. Mục Keychain của nó có biến mất không?

## Trong ứng dụng AI Switch (tab Claude Code)
6. Mở ứng dụng: có ghi chú "mỗi tài khoản có thư mục đăng nhập riêng", **không** có nút Đồng bộ và nút "Chuyển sang".
7. **Thêm tài khoản** → đăng nhập ở cửa sổ Terminal mở ra → ứng dụng thấy tài khoản mới (email, gói, hạn). Lưu với tên bất kỳ.
8. Thêm tài khoản thứ hai (khác email). Hai dòng, hai email khác nhau. Tài khoản Claude chính vẫn nguyên.
9. Nút **Mở Claude Code bằng tài khoản này** mở Terminal; trong đó `/status` hoặc `claude auth status` ra đúng email của dòng đã bấm.
10. **Đổi tên** một dòng; sau đó nút Mở vẫn vào đúng tài khoản, không bị đòi đăng nhập lại (thư mục cấu hình không bị đổi).
11. Menu **Kiểm tra thật (hi)** trả kết quả (dùng một tài khoản ít quan trọng).
12. Trong Terminal đăng xuất tài khoản đó (`CLAUDE_CONFIG_DIR=<thư mục> claude auth logout`), mở lại ứng dụng: dòng đó hiện **Đăng nhập lại**. Bấm và đăng nhập đúng tài khoản: hết cảnh báo; đăng nhập sai tài khoản: bị từ chối.
13. **Xoá** một dòng, bấm Hoàn tác trong 30 phút: dòng quay lại và vẫn dùng được. Xoá và để quá 30 phút: mục Keychain của nó được dọn.
14. Codex và Gemini (nếu dùng): lưu, chuyển, mở. Ghi lại nếu CLI của chúng lưu token ở Keychain (khi đó "Chuyển sang" sẽ không có tác dụng).

## CLI `aisw`
15. `aisw doctor`, `aisw login --name thu`, `aisw list`, `aisw run thu -- auth status`, `aisw health thu`. `aisw use/save/sync` phải báo mã 2 kèm lời giải thích.

## Ghi lại
- Phiên bản macOS, chip (Apple Silicon/Intel), `claude --version`.
- Bước nào hỏng, thông báo trên màn hình, và (nếu có) nội dung từ **Trợ giúp → Báo cáo chẩn đoán** (báo cáo đã che email và đường dẫn, không có token).
