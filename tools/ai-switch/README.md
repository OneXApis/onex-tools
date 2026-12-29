# ai-switch

Ứng dụng giao diện (Electron) để **chuyển nhanh tài khoản Claude Code, Codex và Gemini CLI** và **đồng bộ giao diện Claude Code giữa hai máy**. Thay cho việc gõ lệnh `cswitch` / `cc`.

> Chỉ dành cho **tài khoản của chính bạn, trên máy của bạn**. Đây là công cụ độc lập của OneXApis, không phải sản phẩm của Anthropic, OpenAI hay Google. Xem [Bảo mật](#bảo-mật).

## Chạy

```
cd tools/ai-switch
npm install
npm start
```

Chạy test logic: `npm test` (dùng thư mục tạm và dữ liệu giả, không đụng token thật).

Icon ứng dụng: chữ X của OneX (lấy từ `onex-erp/public/Logo Xb_App Icon.svg`, bỏ chữ "b" của Xbots) kèm huy hiệu hai mũi tên. Mỗi tool trong `onex-tools` là một ứng dụng riêng: dùng chung chữ X và đổi huy hiệu theo từng tool. Bộ icon (`assets/icon.svg` làm gốc, `icon.png` và `icon.ico` được sinh ra): sửa SVG rồi chạy `npm run icons`. Icon trong giao diện nằm ở `renderer/icons.js` (SVG nét 24x24, dựng bằng DOM).

## Dùng

1. Đăng nhập CLI (`claude`, `codex login`, `gemini`) bằng tài khoản đầu tiên, mở ứng dụng, chọn tab nhà cung cấp, đặt tên rồi bấm **Lưu tài khoản đang đăng nhập**.
2. Đăng nhập tài khoản thứ hai bằng CLI, lưu tiếp. Mỗi tài khoản chỉ đăng nhập một lần.
3. Bấm **Chuyển sang** để đổi tài khoản, **Chuyển và mở** để đổi rồi mở cửa sổ CLI mới, **Mở song song** để chạy một tài khoản khác trong cửa sổ riêng mà không đổi tài khoản chính (Claude Code và Codex; Gemini chưa hỗ trợ).
4. **Tự lưu** cập nhật token của tài khoản đang dùng (refresh token có thể đã xoay) hoặc tạo profile cho tài khoản mới.

### Tab "Đồng bộ giao diện"

Xuất `statusline.js`, mod `status-panel` và theme ra một file JSON, mang sang máy kia rồi nhập. File **không** chứa token, `settings.json` nguyên bản hay dữ liệu ticket (`panel-status.json`). Đường dẫn thư mục người dùng được đổi tự động theo từng máy. Khi nhập, ứng dụng liệt kê file sẽ ghi và hỏi xác nhận; file cũ được sao lưu với đuôi `.bak-<thời gian>`. `statusLine` trong `settings.json` chỉ được đặt khi bạn tick ô tương ứng và máy đó chưa có.

## Nơi lưu

| | Đăng nhập đang dùng | Profile đã lưu |
|---|---|---|
| Claude Code | `~/.claude/.credentials.json` + `oauthAccount` trong `~/.claude.json` | `~/.claude-profiles/<tên>/` (cùng định dạng với `cswitch`, dùng chung được) |
| Codex | `~/.codex/auth.json` (hoặc `CODEX_HOME`) | `~/.codex-profiles/<tên>/` |
| Gemini CLI | `~/.gemini/oauth_creds.json` + `google_accounts.json` | `~/.gemini-profiles/<tên>/` |

Giới hạn đã biết:
- **Codex** chỉ hỗ trợ khi CLI lưu đăng nhập ở dạng file (`cli_auth_credentials_store = "file"` hoặc `auto` mà không có keyring). Nếu bạn dùng keyring của hệ điều hành thì ứng dụng không thấy đăng nhập.
- **macOS** chưa hỗ trợ Claude Code (token nằm trong Keychain). Mở terminal tự động mới có cho Windows và macOS.
- Chưa kiểm chứng với CLI thật sau khi khôi phục token; hãy thử trên một tài khoản phụ trước.

## Bảo mật

- Token **không bao giờ** được gửi sang giao diện: tiến trình chính chỉ trả email, gói và tên profile.
- Giao diện chạy với `contextIsolation`, `sandbox`, tắt `nodeIntegration`, CSP chỉ cho phép file nội bộ, chặn điều hướng và cửa sổ mới. Không có kết nối mạng nào.
- Tên profile chỉ gồm chữ, số, `_ . -`, không bắt đầu bằng dấu chấm (chặn `..`), nên không thoát khỏi thư mục lưu.
- File token ghi nguyên tử và với quyền `0600` (trên hệ điều hành hỗ trợ).
- **Không commit** `~/.claude-profiles`, `~/.codex-profiles`, `~/.gemini-profiles` hay file xuất giao diện lên nơi công khai.
- **Gemini:** điều khoản của Gemini CLI không cho phép dùng phần mềm bên thứ ba để lấy hoặc dùng lại OAuth của nó. Công cụ này chỉ chép file đăng nhập của chính bạn qua lại để chính Gemini CLI dùng, không dùng token ở chỗ khác, nhưng bạn tự cân nhắc theo điều khoản hiện hành.
