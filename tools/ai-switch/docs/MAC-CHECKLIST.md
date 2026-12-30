# Kiểm tra trên máy Mac (dành cho người có Mac)

Chế độ thư mục riêng của Claude Code trên macOS **đã được viết dựa trên tài liệu và thử bằng CLI giả**, chưa chạy trên Mac thật. File này là danh sách để kiểm chứng. Gửi lại kết quả (đạt / hỏng + thông báo lỗi), **không gửi token hay nội dung thư mục `.claude`**.

## Cách cài
- Có sẵn file `.dmg` từ trang Releases (nếu đã có): mở, kéo vào Applications. macOS chặn vì chưa ký: mở app một lần (sẽ bị chặn), vào System Settings → Privacy & Security, kéo xuống bấm **Open Anyway** rồi xác nhận (macOS 15 trở lên không còn cách chuột phải → Mở); hoặc chạy `xattr -dr com.apple.quarantine "/Applications/AI Switch.app"` trong Terminal.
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

---

# Bản Tauri trên macOS (thử nghiệm, chưa dựng lần nào)

Bản Windows 0.5.0 đã chuyển sang Tauri (lõi Rust). Bản Mac bằng Tauri **đã được cấu hình và biên dịch thử phần lõi cho macOS từ Windows** (`cargo check --target aarch64-apple-darwin` và `x86_64-apple-darwin` cho lõi và CLI đều qua), nhưng **chưa dựng, chưa chạy** lần nào. Phần ứng dụng Tauri không kiểm tra chéo được từ Windows nên có thể còn lỗi biên dịch.

## Dựng (cần Xcode Command Line Tools, Node 20+, Rust)
```
xcode-select --install                                   # nếu chưa có
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y && . "$HOME/.cargo/env"
cd tools/ai-switch && npm ci
npm test                      # 98 test JS (cái nào hỏng thì ghi lại, đó là phát hiện cho macOS)
npm run rust:parity           # test Rust + đối chiếu CLI Rust với bản JS
npm run tauri:build           # -> dist-tauri/AI-Switch-<v>-<arm64|x64>.dmg
npm run smoke:tauri && npm run e2e:tauri
```
Hoặc chạy quy trình Codemagic `ai-switch-tauri-mac-verify` (báo cáo ở artifact `report/*.txt`).

## Cần xem kỹ (khác với Windows)
1. Biên dịch được không? Nếu lỗi, gửi nguyên văn dòng lỗi đầu tiên (thường ở `rust/app` hoặc `rust/core/src/terminal.rs`).
2. Cửa sổ mở được và giao diện vẽ đúng (WKWebView, khác Chromium): chữ, nút, cuộn, hộp thoại có tiêu đề/chân dính, sáng/tối.
3. Kênh IPC hoạt động (CSP cho `ipc:`): danh sách tài khoản hiện ra; nếu trang trống, mở Safari → Develop để xem lỗi CSP.
4. Mở Terminal bằng `osascript` (nút "Mở ... bằng tài khoản này") và macOS hỏi quyền **Automation**: cho phép; ghi lại nếu bị chặn.
5. Khay (menu bar) và thông báo: bật trong Cài đặt; biểu tượng có hiện, macOS có hỏi quyền thông báo không.
6. Hộp thoại chọn thư mục, lưu/nhập file giao diện, nút Báo lỗi (chép vào bộ nhớ tạm, mở trình duyệt).
7. Gatekeeper: bản chưa ký bị chặn; mở bằng Privacy & Security → Open Anyway (macOS 15 trở lên) hoặc `xattr` như trên. Ghi lại mọi bước thấy khác hướng dẫn.
8. Toàn bộ mục 6–15 của phần Claude Code ở trên (thư mục riêng, Keychain, đăng nhập, xoá/hoàn tác).
9. Sao lưu: nếu bản Tauri lỗi nặng, bản Electron cũ vẫn dựng được bằng `npm run dist:mac`.
