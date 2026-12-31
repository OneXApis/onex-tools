# AI Switch

Ứng dụng giao diện (Electron) để **chuyển nhanh tài khoản Claude Code, Codex và Gemini CLI**, **đăng nhập tài khoản mới ngay trong ứng dụng** và **đồng bộ giao diện Claude Code giữa hai máy**. Giao diện sáng, tối hoặc theo thiết bị; tiếng Việt và tiếng Anh.

> Chỉ dành cho **tài khoản của chính bạn, trên máy của bạn**. Đây là công cụ độc lập của OneXApis, không phải sản phẩm của Anthropic, OpenAI hay Google. Xem [Bảo mật](#bảo-mật).
>
> **Hướng dẫn người dùng: [docs/GUIDE.md](docs/GUIDE.md). Phát hành: [docs/RELEASE.md](docs/RELEASE.md). Lịch sử: [CHANGELOG.md](CHANGELOG.md).**
>
> **Tài liệu bàn giao đầy đủ (kiến trúc, đóng gói, giới hạn, checklist thử): [docs/HANDOVER.md](docs/HANDOVER.md).**

## Tải về

| Hệ điều hành | Bấm để tải | Dung lượng |
|---|---|---|
| **Windows 10/11 (64-bit)** | **[AI-Switch-Setup-0.7.1-x64.exe](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.1/AI-Switch-Setup-0.7.1-x64.exe)** | khoảng 2,3 MB |
| **Dòng lệnh `aisw` (Windows)** — chạy được không cần Node, dùng cho `aisw claude`, hook, script | **[aisw-0.7.1-x64.exe](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.1/aisw-0.7.1-x64.exe)** | khoảng 1,5 MB |
| **macOS (Apple Silicon, thử nghiệm, chưa ký)** | **[AI-Switch-0.7.1-arm64.dmg](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.1/AI-Switch-0.7.1-arm64.dmg)** (mở: System Settings → Privacy & Security → Open Anyway; không thấy nút đó hoặc báo app bị hỏng thì chạy `xattr -dr com.apple.quarantine "/Applications/AI Switch.app"`; chưa ai thử tay trên Mac, xem [docs/MAC-CHECKLIST.md](docs/MAC-CHECKLIST.md)). Mac Intel chưa có bản | khoảng 3,2 MB |

Tải xong chạy file, bấm **Next** là xong (không cần quyền quản trị). Lần đầu Windows hiện *"Windows đã bảo vệ PC của bạn"* vì bản này chưa ký số: bấm **Thông tin thêm → Vẫn chạy**. Mọi bản cũ nằm ở [trang Releases](https://github.com/OneXApis/onex-tools/releases).

## Tính năng chính
- Lưu và chuyển nhiều tài khoản Claude Code (cả Codex, Gemini), mở công cụ dòng lệnh bằng đúng tài khoản, ở thư mục làm việc chọn trước.
- Cho biết tài khoản nào hết hạn hoặc sắp hết hạn, kiểm tra thật bằng một prompt ngắn, nhắc trước khi hết hạn.
- Đăng nhập tài khoản mới hoặc đăng nhập lại chỉ một lần bấm, không đụng tài khoản đang dùng.
- Nhãn, ghi chú, ghim, sắp xếp; xoá có thể hoàn tác (30 phút); khay hệ thống; sáng/tối/theo thiết bị; tiếng Việt và tiếng Anh.
- **Mức đã dùng từng tài khoản** (Claude, Codex) kèm giờ reset; bảng thao tác nhanh ở khay cập nhật trực tiếp, chuyển tài khoản bằng một lần bấm; hết limit thì ưu tiên tài khoản còn nhiều hạn mức nhất.
- Đồng bộ giao diện Claude Code giữa hai máy; báo cáo chẩn đoán đã che dữ liệu nhạy cảm; quy tắc công ty tuỳ chọn.

## Cài đặt nhanh (không cần clone, không cần build)

1. Mở trang **[Releases](https://github.com/OneXApis/onex-tools/releases)** của repo và chọn bản `ai-switch-v…` mới nhất.
2. Ở mục **Assets**, tải file đúng hệ điều hành:

| Hệ điều hành | File | Trạng thái |
|---|---|---|
| Windows 10/11 (64-bit) | `AI-Switch-Setup-<phiên bản>-x64.exe` (từ 0.5.0, bản Tauri nhỏ, cần WebView2 có sẵn trên Windows 11) | Có bản dựng sẵn |
| macOS (Apple Silicon và Intel) | `AI-Switch-<phiên bản>-universal.dmg` hoặc `.zip` | **Chưa có bản dựng sẵn.** macOS chỉ dựng được trên máy Mac hoặc Codemagic (xem [docs/RELEASE.md](docs/RELEASE.md)) |
| Linux | — | Chưa hỗ trợ |

3. **Windows:** chạy file `.exe`, chọn thư mục cài (không cần quyền quản trị). Lần đầu Windows có thể hiện *"Windows đã bảo vệ PC của bạn"* vì bản này **chưa ký số**: bấm **Thông tin thêm → Vẫn chạy**.
4. **macOS (khi có bản dựng):** mở `.dmg`, kéo **AI Switch** vào **Applications**. Lần đầu macOS chặn vì chưa ký/notarize: mở app một lần (sẽ bị chặn), vào System Settings → Privacy & Security, kéo xuống bấm **Open Anyway** rồi xác nhận (macOS 15 trở lên không còn cách chuột phải → Mở); hoặc chạy `xattr -dr com.apple.quarantine "/Applications/AI Switch.app"` trong Terminal. Claude Code trên macOS lưu token trong Keychain nên ứng dụng dùng chế độ thư mục riêng cho từng tài khoản (thêm tài khoản bằng nút Đăng nhập, không có nút Chuyển sang); chưa ai thử tay trên Mac.
5. **Kiểm tra file tải về:** mỗi bản phát hành kèm `SHA256SUMS-windows.txt` và `SHA256SUMS-macos.txt` (mỗi hệ điều hành một file). Windows: `Get-FileHash .\AI-Switch-Setup-<phiên bản>.exe -Algorithm SHA256`; macOS/Linux: `shasum -a 256 <file>`. Hai giá trị phải trùng nhau.

> Bản dựng sẵn **chưa ký số**. Chỉ tải từ trang Releases chính thức của repo này, không tải từ nguồn khác.

Gỡ cài đặt, cách dùng hằng ngày và xử lý sự cố: xem [docs/GUIDE.md](docs/GUIDE.md).

## Dòng lệnh `aisw` (cùng lõi, cùng kho profile với ứng dụng)

Dùng cho máy chủ không có giao diện, script và hook. Cần Node 20 trở lên. Chạy từ mã nguồn: `node tools/ai-switch/bin/aisw.js <lệnh>` (hoặc `npm link` trong `tools/ai-switch` để có lệnh `aisw`).

| Lệnh | Việc |
|---|---|
| `aisw list` / `current` | Danh sách tài khoản (có trạng thái và hạn) / tài khoản đang dùng |
| `aisw run <tên> [-- đối số]` | **Khuyên dùng:** chạy CLI bằng tài khoản đó trong thư mục cấu hình riêng, không đổi tài khoản chính của máy |
| `aisw use <tên>` | Đổi tài khoản **chính** của máy (hoán đổi file đăng nhập) |
| `aisw login` | Đăng nhập tài khoản mới ngay trong terminal, lưu riêng, không đụng tài khoản chính |
| `aisw save/sync/rename/rm/trash/restore` | Lưu, cập nhật phiên (dùng được trong hook, `--quiet`), đổi tên, xoá có hoàn tác 30 phút |
| `aisw claude [tên] [-- đối số]` | Chạy Claude Code **có giám sát**: hết limit thì tự chuyển sang tài khoản kế tiếp và nối lại cuộc trò chuyện (`--continue`). |
| `aisw hook install\|uninstall\|status` | Gắn/gỡ hook vào `settings.json` của Claude Code: tự lưu token khi mở/đóng phiên và báo hết limit. Giữ nguyên hook khác, lưu bản cũ `settings.json.aisw.bak` |
| `aisw usage [tên] [--refresh]` | Mức đã dùng và giờ reset của từng tài khoản. `--refresh` hỏi lại máy chủ (Claude: một prompt "hi" mỗi tài khoản); Codex tự đọc từ file phiên trên máy |
| `aisw live install\|uninstall\|status` | Theo dõi trực tiếp Claude Code: đọc mức đã dùng qua status line sau mỗi lượt trả lời, không tốn prompt. Status line đang có vẫn chạy và được trả lại nguyên vẹn khi gỡ |
| `aisw limits [--clear [tên]]` | Tài khoản đang trong thời gian chờ sau khi hết limit (tới giờ reset thật nếu biết, không thì 60 phút, đổi bằng `AISW_COOLDOWN_MIN`) |
| `aisw prune [--days N] [--yes]` | Liệt kê profile quá N ngày (mặc định 30) chưa đồng bộ, hỏi từng cái trước khi xoá (vào thùng rác 30 phút) |
| `aisw health [tên\|--all]` | Kiểm tra thật bằng một prompt "hi" (chỉ Claude Code) |
| `aisw doctor` | Phiên bản CLI, lưu ý theo hệ điều hành |
| `aisw completions <bash\|zsh\|fish\|powershell>` | Mã gợi ý lệnh và tên tài khoản |

Tuỳ chọn chung: `-p claude|codex|gemini`, `--json` (đầu ra và lỗi dạng JSON). Mã thoát: 0 ok, 1 lỗi chung, 2 sai cú pháp, 3 không tìm thấy, 4 cần đăng nhập lại, 5 đang bị dùng/bận. Không bao giờ in token. Thông báo bằng tiếng Việt.

**Tự chuyển khi hết limit:** `aisw hook install` rồi chạy Claude bằng `aisw claude <tên>`. Khi Claude báo `rate_limit`, hook ghi cờ; `aisw claude` đợi 3 giây, tắt Claude, ghi nhớ tài khoản vừa hết limit, chọn tài khoản kế tiếp (bỏ qua tài khoản cần đăng nhập lại hoặc đang trong thời gian chờ) và mở lại với `--continue`. Không còn lựa chọn thì dừng với mã 5. Ứng dụng giao diện làm phần tương đương: nút **Gắn hook** ở Cài đặt, nhãn "Hết limit" trên tài khoản và thanh gợi ý chuyển sang tài khoản kế tiếp (không tự chuyển khi không có `aisw claude` giám sát). Trên macOS (chế độ thư mục riêng) mỗi tài khoản có lịch sử trò chuyện riêng nên `--continue` sau khi chuyển không nối được cuộc trò chuyện cũ. Giới hạn: chỉ kiểm chứng với lỗi 429 giả lập, chưa với limit theo gói thật của Anthropic (chưa biết hook nhận đúng `rate_limit` hay giá trị khác); lỗi 429 tạm thời cũng có thể kích hoạt chuyển.

**Vì sao `run` được khuyên dùng hơn `use`:** `run` để chính CLI tự đăng nhập và tự làm mới token trong thư mục cấu hình riêng của tài khoản (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`), nên không tranh nhau với tài khoản chính và không phụ thuộc cách CLI lưu token ở từng hệ điều hành. Token được làm mới trong thư mục đó sẽ tự chép ngược về profile (cả ứng dụng lẫn CLI). `use` hoán đổi file đăng nhập nên **chưa hỗ trợ macOS** (Claude Code lưu token trong Keychain ở đó).

## Chạy từ mã nguồn (dành cho người phát triển)

```
cd tools/ai-switch
npm install
npm start
```

Kiểm thử: `npm test` (đơn vị, dữ liệu giả và CLI giả, không đụng token thật); `npm run e2e` (đi qua từng nút trong ứng dụng thật bằng dữ liệu giả, cần bản đóng gói hoặc Electron); `npm run smoke` (tự kiểm tra bản đã đóng gói). Những gì chưa tự động hoá được: hộp chọn file của hệ điều hành thật, mở trình duyệt/terminal thật, khay hệ thống, thông báo hệ điều hành.

## Tự dựng bộ cài (dành cho người phát hành)

| Hệ điều hành | Lệnh (chạy trên chính hệ điều hành đó) | Kết quả |
|---|---|---|
| Windows (Tauri, khuyên dùng) | `npm run tauri:build` | `dist-tauri/AI-Switch-Setup-<phiên bản>-x64.exe` |
| Windows (Electron, bản cũ) | `npm run dist:win` | `dist/AI-Switch-Setup-<phiên bản>.exe` |
| macOS | `npm run dist:mac` | `dist/AI-Switch-<phiên bản>-universal.dmg` và `.zip` |

Quy trình phát hành đầy đủ (kiểm tra, dựng, đưa lên Releases): [docs/RELEASE.md](docs/RELEASE.md). macOS chưa từng được dựng thử.

## Dùng

1. **Thêm tài khoản mới:** bấm **Thêm tài khoản mới**. Một cửa sổ terminal chạy `claude auth login` và trình duyệt mở trang đăng nhập; đăng nhập xong ứng dụng tự nhận ra và tự lưu (Claude Code và Codex đăng nhập **riêng**, không đổi tài khoản đang dùng của máy). Gemini CLI đăng nhập thủ công rồi bấm "Đã đăng nhập xong". Không có trình duyệt ở máy này hoặc đăng nhập hộ người khác: dùng **"Đăng nhập hộ / máy không có trình duyệt"** (chỉ Claude Code; xem [docs/GUIDE.md](docs/GUIDE.md) về rủi ro).
2. **Đổi tài khoản:** **Chuyển sang** đổi tài khoản chính; **Chuyển và mở** đổi rồi mở CLI (ở thư mục làm việc đã đặt cho tài khoản); **Mở song song** chạy tài khoản khác ở cửa sổ riêng mà không đổi tài khoản chính (Claude Code và Codex).
3. **Biết tài khoản nào cần đăng nhập lại:** ứng dụng đọc **hạn đăng nhập thật** của Claude Code (không gọi mạng) và hiện "đăng nhập còn N ngày", cảnh báo khi còn ≤ 7 ngày hoặc đã hết. **Kiểm tra đăng nhập** (một tài khoản) và **Kiểm tra tất cả** gửi một prompt "hi" thật bằng token của tài khoản đó và chỉ chạy khi bạn bấm. Có thể bật thông báo nhắc trước khi hết hạn.
4. **Mỗi dòng** có một nút chính (Chuyển sang hoặc Đăng nhập lại); các thao tác khác trong menu ⋯: nhãn và ghi chú, ghim, thư mục làm việc, đổi tên, xoá. **Xoá có thể hoàn tác trong 30 phút** (nút Hoàn tác hoặc "Khôi phục…"). Có tìm kiếm khi từ 6 tài khoản và nút sắp xếp theo tên hoặc gần đây.
5. **Cập nhật phiên đăng nhập** lưu lại phiên mới nhất của tài khoản đang dùng (refresh token có thể đã xoay) hoặc tạo profile cho tài khoản mới.
6. **Cài đặt** (thanh bên): giao diện sáng/tối/theo thiết bị, ngôn ngữ, báo bản mới, khay hệ thống, nhắc hết hạn, báo cáo chẩn đoán và nút báo lỗi lên GitHub.

### Tab "Đồng bộ giao diện"

Xuất `statusline.js`, mod `status-panel` và theme ra một file JSON, mang sang máy kia rồi nhập. File **không** chứa token, `settings.json` nguyên bản hay dữ liệu ticket (`panel-status.json`). Đường dẫn thư mục người dùng đổi tự động theo từng máy. Khi nhập, ứng dụng liệt kê file sẽ ghi và hỏi xác nhận; file cũ được sao lưu với đuôi `.bak-<thời gian>`.

## Nơi lưu

| | Đăng nhập đang dùng | Profile đã lưu |
|---|---|---|
| Claude Code | `~/.claude/.credentials.json` + `oauthAccount` trong `~/.claude.json` | `~/.claude-profiles/<tên>/` |
| Codex | `~/.codex/auth.json` (hoặc `CODEX_HOME`) | `~/.codex-profiles/<tên>/` |
| Gemini CLI | `~/.gemini/oauth_creds.json` + `google_accounts.json` | `~/.gemini-profiles/<tên>/` |

Giới hạn chính: chỉ đăng nhập bằng tài khoản (chưa có khoá API); Codex cần CLI lưu đăng nhập dạng file; Claude Code trên macOS chạy ở chế độ thư mục riêng (thử nghiệm, chưa kiểm chứng trên Mac thật, xem [docs/MAC-CHECKLIST.md](docs/MAC-CHECKLIST.md));  **chưa từng kiểm chứng với tài khoản thật**: health check "hi", đăng nhập một lần bấm và đăng nhập hộ mới chạy với CLI giả (CLI thật mới chứng minh đến bước in liên kết và lời nhắc dán mã). Khay hệ thống, thông báo hệ điều hành, macOS và Codemagic chưa được kiểm tra. Danh sách đầy đủ ở HANDOVER.

## Icon

Chữ X của OneX (lấy từ `onex-erp/public/Logo Xb_App Icon.svg`, bỏ chữ "b" của Xbots) kèm huy hiệu hai mũi tên. Mỗi tool trong `onex-tools` là một ứng dụng riêng: dùng chung chữ X, đổi huy hiệu theo tool. Gốc là `assets/icon.svg`; `npm run icons` sinh lại `icon.png`, `icon.ico`. Icon giao diện ở `renderer/icons.js`.

## Bảo mật

- Token **không bao giờ** sang giao diện: tiến trình chính chỉ trả email, gói và tên profile.
- `contextIsolation`, `sandbox`, tắt `nodeIntegration`, CSP chặt, chặn điều hướng và cửa sổ mới. **Mặc định ứng dụng không dùng mạng.** Chỉ khi bạn bật "Báo bản mới" thì hỏi trang phát hành công khai của GitHub (không gửi dữ liệu của bạn); nút "Báo lỗi" mở trang tạo issue (bạn tự dán báo cáo đã che); đăng nhập và kiểm tra thật do chính CLI (`claude`) thực hiện, ứng dụng không tự gọi dịch vụ của Anthropic/OpenAI/Google.
- Tên profile chỉ gồm chữ, số, `_ . -`, không bắt đầu bằng dấu chấm (chặn `..`).
- Đăng nhập mới dùng thư mục tạm riêng, xoá ngay sau khi lưu; thư mục dở dang quá 24 giờ được dọn.
- **Không commit** `~/.claude-profiles`, `~/.codex-profiles`, `~/.gemini-profiles` hay file xuất giao diện.
- **Điều khoản nhà cung cấp:** đã đọc điều khoản của Anthropic, OpenAI, Google và tóm tắt ở [docs/POLICY.md](docs/POLICY.md). Điểm chính: chỉ dùng cho tài khoản của chính bạn; Anthropic không cho bên thứ ba lưu thông tin đăng nhập Claude.ai (chế độ thư mục riêng không lưu token, chế độ chép file thì có); Google coi việc dùng OAuth của Gemini CLI trong phần mềm bên thứ ba là vi phạm (công cụ không gọi API của Google, chỉ chép file cho chính `gemini` dùng, vẫn là vùng xám).
