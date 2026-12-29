# AI Switch

Ứng dụng giao diện (Electron) để **chuyển nhanh tài khoản Claude Code, Codex và Gemini CLI**, **đăng nhập tài khoản mới ngay trong ứng dụng** và **đồng bộ giao diện Claude Code giữa hai máy**. Thay cho việc gõ lệnh `cswitch` / `cc`. Giao diện sáng, tối hoặc theo thiết bị; tiếng Việt và tiếng Anh.

> Chỉ dành cho **tài khoản của chính bạn, trên máy của bạn**. Đây là công cụ độc lập của OneXApis, không phải sản phẩm của Anthropic, OpenAI hay Google. Xem [Bảo mật](#bảo-mật).
>
> **Hướng dẫn người dùng: [docs/GUIDE.md](docs/GUIDE.md). Phát hành: [docs/RELEASE.md](docs/RELEASE.md). Lịch sử: [CHANGELOG.md](CHANGELOG.md).**
>
> **Tài liệu bàn giao đầy đủ (kiến trúc, đóng gói, giới hạn, checklist thử): [docs/HANDOVER.md](docs/HANDOVER.md).**

## Tính năng chính
- Lưu và chuyển nhiều tài khoản Claude Code (cả Codex, Gemini), mở công cụ dòng lệnh bằng đúng tài khoản, ở thư mục làm việc chọn trước.
- Cho biết tài khoản nào hết hạn hoặc sắp hết hạn, kiểm tra thật bằng một prompt ngắn, nhắc trước khi hết hạn.
- Đăng nhập tài khoản mới hoặc đăng nhập lại chỉ một lần bấm, không đụng tài khoản đang dùng.
- Nhãn, ghi chú, ghim, sắp xếp; xoá có thể hoàn tác (30 phút); khay hệ thống; sáng/tối/theo thiết bị; tiếng Việt và tiếng Anh.
- Đồng bộ giao diện Claude Code giữa hai máy; báo cáo chẩn đoán đã che dữ liệu nhạy cảm; quy tắc công ty tuỳ chọn.

## Cài đặt nhanh (không cần clone, không cần build)

1. Mở trang **[Releases](https://github.com/OneXApis/onex-tools/releases)** của repo và chọn bản `ai-switch-v…` mới nhất.
2. Ở mục **Assets**, tải file đúng hệ điều hành:

| Hệ điều hành | File | Trạng thái |
|---|---|---|
| Windows 10/11 (64-bit) | `AI-Switch-Setup-<phiên bản>.exe` | Có bản dựng sẵn |
| macOS (Apple Silicon và Intel) | `AI-Switch-<phiên bản>-universal.dmg` hoặc `.zip` | **Chưa có bản dựng sẵn.** macOS chỉ dựng được trên máy Mac hoặc Codemagic (xem [docs/RELEASE.md](docs/RELEASE.md)) |
| Linux | — | Chưa hỗ trợ |

3. **Windows:** chạy file `.exe`, chọn thư mục cài (không cần quyền quản trị). Lần đầu Windows có thể hiện *"Windows đã bảo vệ PC của bạn"* vì bản này **chưa ký số**: bấm **Thông tin thêm → Vẫn chạy**.
4. **macOS (khi có bản dựng):** mở `.dmg`, kéo **AI Switch** vào **Applications**. Lần đầu macOS có thể chặn vì chưa ký/notarize: chuột phải → **Mở**, hoặc chạy `xattr -dr com.apple.quarantine "/Applications/AI Switch.app"`. Lưu ý Claude Code trên macOS lưu token trong Keychain nên **chưa được hỗ trợ**; phần còn lại chưa thử trên Mac.
5. **Kiểm tra file tải về:** mỗi bản phát hành kèm `SHA256SUMS-windows.txt` và `SHA256SUMS-macos.txt` (mỗi hệ điều hành một file). Windows: `Get-FileHash .\AI-Switch-Setup-<phiên bản>.exe -Algorithm SHA256`; macOS/Linux: `shasum -a 256 <file>`. Hai giá trị phải trùng nhau.

> Bản dựng sẵn **chưa ký số**. Chỉ tải từ trang Releases chính thức của repo này, không tải từ nguồn khác.

Gỡ cài đặt, cách dùng hằng ngày và xử lý sự cố: xem [docs/GUIDE.md](docs/GUIDE.md).

## Chạy từ mã nguồn (dành cho người phát triển)

```
cd tools/ai-switch
npm install
npm start
```

Test logic: `npm test` (dữ liệu giả và Claude giả, không đụng token thật). Tự kiểm tra bản đã đóng gói: `npm run smoke`.

## Tự dựng bộ cài (dành cho người phát hành)

| Hệ điều hành | Lệnh (chạy trên chính hệ điều hành đó) | Kết quả |
|---|---|---|
| Windows | `npm run dist:win` | `dist/AI-Switch-Setup-<phiên bản>.exe` |
| macOS | `npm run dist:mac` | `dist/AI-Switch-<phiên bản>-universal.dmg` và `.zip` |

Quy trình phát hành đầy đủ (kiểm tra, dựng, đưa lên Releases): [docs/RELEASE.md](docs/RELEASE.md). macOS chưa từng được dựng thử.

## Dùng

1. Bấm **Thêm tài khoản mới**: cửa sổ terminal mở ra để đăng nhập (với Claude Code và Codex, tài khoản này đăng nhập **riêng**, không đổi tài khoản đang dùng của máy). Ứng dụng tự nhận ra khi đăng nhập xong, bạn đặt tên và bấm **Lưu profile**. Đã đăng nhập sẵn trên máy thì lưu bằng ô "Lưu tài khoản đang dùng".
2. **Chuyển sang** để đổi tài khoản, **Chuyển và mở** để đổi rồi mở cửa sổ CLI mới, **Mở song song** để chạy tài khoản khác ở cửa sổ riêng mà không đổi tài khoản chính (Claude Code và Codex).
3. **Báo hỏng, hạn đăng nhập và kiểm tra thật:** ứng dụng đọc **hạn đăng nhập thật** của Claude Code (miễn phí, không gọi mạng) và hiện "đăng nhập còn N ngày" hoặc cảnh báo khi còn ≤ 7 ngày. Nút **Kiểm tra tất cả** (hoặc menu ⋯ → Kiểm tra đăng nhập) gọi Claude một lần với tin nhắn "hi" để máy chủ xác thực thật; tốn một lượt rất nhỏ trong hạn mức và chỉ chạy khi bạn bấm. **Đăng nhập tài khoản mới chỉ một lần bấm:** trình duyệt mở trang đăng nhập, ứng dụng tự nhận ra và tự lưu. Về nhãn đỏ/vàng: thẻ có nhãn đỏ "Cần đăng nhập lại" (file thiếu hoặc hỏng) hoặc vàng "Có thể đã hết hạn" (lưu lâu). Bấm **Đăng nhập lại**, ứng dụng chỉ nhận đúng tài khoản đó. Tài khoản trùng được gom một thẻ; bấm **Dọn bản trùng** để xoá bản thừa.
4. **Mỗi dòng** có một nút chính (Chuyển sang hoặc Đăng nhập lại); **Chuyển và mở**, **Mở song song**, **Đổi tên**, **Xoá** nằm trong menu ⋯. Cài đặt (giao diện sáng/tối/theo thiết bị, ngôn ngữ) ở thanh bên trái dưới cùng.
5. **Cập nhật phiên đăng nhập** lưu lại phiên mới nhất của tài khoản đang dùng (refresh token có thể đã xoay) hoặc tạo profile cho tài khoản mới.


### Tab "Đồng bộ giao diện"

Xuất `statusline.js`, mod `status-panel` và theme ra một file JSON, mang sang máy kia rồi nhập. File **không** chứa token, `settings.json` nguyên bản hay dữ liệu ticket (`panel-status.json`). Đường dẫn thư mục người dùng đổi tự động theo từng máy. Khi nhập, ứng dụng liệt kê file sẽ ghi và hỏi xác nhận; file cũ được sao lưu với đuôi `.bak-<thời gian>`.

## Nơi lưu

| | Đăng nhập đang dùng | Profile đã lưu |
|---|---|---|
| Claude Code | `~/.claude/.credentials.json` + `oauthAccount` trong `~/.claude.json` | `~/.claude-profiles/<tên>/` (dùng chung với `cswitch`) |
| Codex | `~/.codex/auth.json` (hoặc `CODEX_HOME`) | `~/.codex-profiles/<tên>/` |
| Gemini CLI | `~/.gemini/oauth_creds.json` + `google_accounts.json` | `~/.gemini-profiles/<tên>/` |

Giới hạn chính: chỉ đăng nhập bằng tài khoản (chưa có khoá API); Codex cần CLI lưu đăng nhập dạng file; Claude Code trên macOS chưa hỗ trợ (Keychain); chưa kiểm chứng với CLI thật. Danh sách đầy đủ ở HANDOVER mục 7.

## Icon

Chữ X của OneX (lấy từ `onex-erp/public/Logo Xb_App Icon.svg`, bỏ chữ "b" của Xbots) kèm huy hiệu hai mũi tên. Mỗi tool trong `onex-tools` là một ứng dụng riêng: dùng chung chữ X, đổi huy hiệu theo tool. Gốc là `assets/icon.svg`; `npm run icons` sinh lại `icon.png`, `icon.ico`. Icon giao diện ở `renderer/icons.js`.

## Bảo mật

- Token **không bao giờ** sang giao diện: tiến trình chính chỉ trả email, gói và tên profile.
- `contextIsolation`, `sandbox`, tắt `nodeIntegration`, CSP chặt, chặn điều hướng và cửa sổ mới. Không dùng mạng.
- Tên profile chỉ gồm chữ, số, `_ . -`, không bắt đầu bằng dấu chấm (chặn `..`).
- Đăng nhập mới dùng thư mục tạm riêng, xoá ngay sau khi lưu; thư mục dở dang quá 24 giờ được dọn.
- **Không commit** `~/.claude-profiles`, `~/.codex-profiles`, `~/.gemini-profiles` hay file xuất giao diện.
- **Gemini:** điều khoản của Gemini CLI không cho dùng phần mềm bên thứ ba để lấy hoặc dùng lại OAuth của nó. Công cụ chỉ chép file đăng nhập của chính bạn qua lại để chính Gemini CLI dùng; bạn tự cân nhắc theo điều khoản hiện hành.
