# AI Switch

**0.8.0 cục bộ** · [Cấu hình Auto Switch](docs/GUIDE.md#auto-switch-cho-codex-và-gemini). Codex Desktop có thể cần mở lại khi chuyển tài khoản. Theo dõi Gemini đang thử nghiệm trên Windows với Gemini CLI 0.74.1. Bản này chưa phát hành. Khi phát hành, người phụ trách cần kiểm tra chữ ký của bộ cài Windows tại địa chỉ dự kiến `https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.8.0/AI-Switch-Setup-0.8.0-x64.exe` trước khi cập nhật bảng tải xuống.

**Nhánh thử nghiệm** · [Hub, Workspace và OneX Standard](docs/WORKSPACE.md) trên Tauri và CLI cùng nhánh. Các bản tải 0.7.3 bên dưới chưa có Hub. Báo cáo nhóm nhập thủ công và chi phí dựa trên đơn giá tự nhập. Cập nhật Windows cần khoá công khai lúc build và release có chữ ký.

Ứng dụng cho Windows, macOS và Linux (Tauri, lõi Rust) để **chuyển nhanh tài khoản Claude Code, Codex và Gemini CLI**, **xem mức đã dùng và giờ reset từng tài khoản**, **đăng nhập tài khoản mới ngay trong ứng dụng** và **đồng bộ giao diện Claude Code giữa hai máy**. Giao diện sáng, tối hoặc theo thiết bị; tiếng Việt và tiếng Anh.

> Chỉ dành cho **tài khoản của chính bạn, trên máy của bạn**. Đây là công cụ độc lập của OneXApis, không phải sản phẩm của Anthropic, OpenAI hay Google. Xem [Bảo mật](#bảo-mật).
>
> **Hướng dẫn người dùng: [docs/GUIDE.md](docs/GUIDE.md). Phát hành: [docs/RELEASE.md](docs/RELEASE.md). Lịch sử: [CHANGELOG.md](CHANGELOG.md).**
>
> **Tài liệu bàn giao đầy đủ (kiến trúc, đóng gói, giới hạn, checklist thử): [docs/HANDOVER.md](docs/HANDOVER.md).**

## Tải và cài

| Máy của bạn | Bấm để tải |
|---|---|
| **Windows 10/11 (64-bit)** | **[AI-Switch-Setup-0.7.3-x64.exe](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.3/AI-Switch-Setup-0.7.3-x64.exe)** (khoảng 2,4 MB) |
| **macOS 11 trở lên** (chip Apple và Intel dùng chung) | **[AI-Switch-0.7.3-universal.zip](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.3/AI-Switch-0.7.3-universal.zip)** (khoảng 6 MB) |
| **Ubuntu 22.04, Debian 12 trở lên** | **[AI-Switch-0.7.3-linux-x64.deb](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.3/AI-Switch-0.7.3-linux-x64.deb)** (khoảng 5 MB) · [bản ARM64](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.3/AI-Switch-0.7.3-linux-arm64.deb) |
| **Linux khác** (Fedora, Arch…) | **[AI-Switch-0.7.3-linux-x64.AppImage](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.3/AI-Switch-0.7.3-linux-x64.AppImage)** (khoảng 79 MB) · [bản ARM64](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.3/AI-Switch-0.7.3-linux-arm64.AppImage) |

**Windows:**
1. Chạy file `.exe` vừa tải.
2. Nếu hiện *"Windows đã bảo vệ PC của bạn"*: bấm **Thông tin thêm → Vẫn chạy**. Bản Windows chưa ký số nên lần đầu có cảnh báo này.
3. Bấm **Next** tới khi xong. Không cần quyền quản trị.

**macOS:**
1. Mở file `.zip` vừa tải.
2. Kéo **AI Switch** vào **Applications** rồi mở. Lần đầu macOS hỏi có chắc muốn mở app tải từ Internet không: bấm **Open**. App đã được ký và Apple duyệt (notarize) nên không cần vào Settings.
3. Lần đầu bấm nút mở Claude, macOS hỏi quyền điều khiển Terminal: bấm **OK**.

**Ubuntu, Debian:** mở terminal ở thư mục vừa tải rồi chạy dòng dưới. Gói này kèm sẵn lệnh `aisw`.
```
sudo apt install ./AI-Switch-0.7.3-linux-x64.deb
```

**Linux khác:** cho phép chạy rồi mở. Nếu báo thiếu FUSE thì cài gói `fuse2` (hoặc `libfuse2`).
```
chmod +x AI-Switch-0.7.3-linux-x64.AppImage && ./AI-Switch-0.7.3-linux-x64.AppImage
```

**Mở lên lần đầu:** cần cài sẵn Claude Code, Codex hoặc Gemini CLI. Bấm **Thêm tài khoản mới**, đăng nhập trên trình duyệt là tài khoản được lưu. Hướng dẫn dùng hằng ngày, gỡ cài đặt và xử lý sự cố: **[docs/GUIDE.md](docs/GUIDE.md)**.

**Cập nhật:** tải bản mới và cài đè, tài khoản và cài đặt giữ nguyên. Chỉ tải từ [trang Releases](https://github.com/OneXApis/onex-tools/releases) của repo này. Muốn kiểm tra file, so SHA256 với file `SHA256SUMS-…txt` của hệ điều hành đó ở cùng trang (Windows: `Get-FileHash <file>`; macOS: `shasum -a 256 <file>`; Linux: `sha256sum <file>`).

## Tính năng chính
- Lưu và chuyển nhiều tài khoản Claude Code (cả Codex, Gemini), mở công cụ dòng lệnh bằng đúng tài khoản, ở thư mục làm việc chọn trước.
- Cho biết tài khoản nào hết hạn đăng nhập hoặc sắp hết hạn, kiểm tra thật bằng một prompt ngắn, nhắc trước khi hết hạn.
- Đăng nhập tài khoản mới hoặc đăng nhập lại chỉ một lần bấm, không đụng tài khoản đang dùng.
- Nhãn, ghi chú, ghim, sắp xếp; xoá có thể hoàn tác (30 phút); khay hệ thống; sáng/tối/theo thiết bị; tiếng Việt và tiếng Anh.
- **Mức đã dùng từng tài khoản** (Claude, Codex) kèm giờ reset; bảng thao tác nhanh ở khay cập nhật trực tiếp, chuyển tài khoản bằng một lần bấm; dự báo lúc hết limit và báo trước; gợi ý tài khoản nên dùng trước.
- Đồng bộ giao diện Claude Code giữa hai máy; báo cáo chẩn đoán đã che dữ liệu nhạy cảm; quy tắc công ty tuỳ chọn.

## Dòng lệnh `aisw` (cùng lõi, cùng kho profile với ứng dụng)

Dùng cho người thích terminal, máy chủ không có giao diện, script và hook. Là một file duy nhất, không cần Node:

- **Windows:** tải [aisw-0.7.3-x64.exe](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.3/aisw-0.7.3-x64.exe), đổi tên thành `aisw.exe`, đặt vào một thư mục có trong `PATH`.
- **macOS (cả hai loại chip):**
  ```
  sudo curl -fL -o /usr/local/bin/aisw --create-dirs https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.3/aisw-0.7.3-macos-universal && sudo chmod +x /usr/local/bin/aisw
  ```
- **Linux** (đã có sẵn nếu cài bằng `.deb`; máy ARM thay `x64` bằng `arm64`):
  ```
  sudo curl -fL -o /usr/local/bin/aisw https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.3/aisw-0.7.3-linux-x64 && sudo chmod +x /usr/local/bin/aisw
  ```

| Lệnh | Việc |
|---|---|
| `aisw list` / `current` | Danh sách tài khoản (có trạng thái và hạn) / tài khoản đang dùng |
| `aisw run <tên> [-- đối số]` | **Khuyên dùng:** chạy CLI bằng tài khoản đó trong thư mục cấu hình riêng, không đổi tài khoản chính của máy |
| `aisw use <tên>` | Đổi tài khoản **chính** của máy (hoán đổi file đăng nhập) |
| `aisw login` | Đăng nhập tài khoản mới ngay trong terminal, lưu riêng, không đụng tài khoản chính |
| `aisw save/sync/rename/rm/trash/restore` | Lưu, cập nhật phiên (dùng được trong hook, `--quiet`), đổi tên, xoá có hoàn tác 30 phút |
| `aisw claude [tên] [-- đối số]` | Chạy Claude Code **có giám sát**: hết limit thì tự chuyển sang tài khoản kế tiếp và nối lại cuộc trò chuyện (`--continue`). |
| `aisw hook install\|uninstall\|status` | Gắn/gỡ hook vào `settings.json` của Claude Code: tự lưu token khi mở/đóng phiên và báo hết limit. Giữ nguyên hook khác, lưu bản cũ `settings.json.aisw.bak` |
| `aisw usage [tên] [--refresh]` | Mức đã dùng và giờ reset của từng tài khoản. `--refresh` hỏi lại máy chủ (Claude: một prompt "hi" mỗi tài khoản); Codex đọc phiên cục bộ và hỗ trợ `aisw usage -p codex --refresh` qua App Server, không gửi prompt |
| `aisw live install\|uninstall\|status` | Theo dõi trực tiếp Claude Code: đọc mức đã dùng qua status line sau mỗi lượt trả lời, không tốn prompt. Status line đang có vẫn chạy và được trả lại nguyên vẹn khi gỡ |
| `aisw limits [--clear [tên]]` | Tài khoản đang trong thời gian chờ sau khi hết limit (tới giờ reset thật nếu biết, không thì 60 phút, đổi bằng `AISW_COOLDOWN_MIN`) |
| `aisw prune [--days N] [--yes]` | Liệt kê profile quá N ngày (mặc định 30) chưa đồng bộ, hỏi từng cái trước khi xoá (vào thùng rác 30 phút) |
| `aisw health [tên\|--all]` | Kiểm tra thật bằng một prompt "hi" (chỉ Claude Code) |
| `aisw doctor` | Phiên bản CLI, lưu ý theo hệ điều hành |
| `aisw completions <bash\|zsh\|fish\|powershell>` | Mã gợi ý lệnh và tên tài khoản |

Tuỳ chọn chung: `-p claude|codex|gemini`, `--json` (đầu ra và lỗi dạng JSON). Mã thoát: 0 ok, 1 lỗi chung, 2 sai cú pháp, 3 không tìm thấy, 4 cần đăng nhập lại, 5 đang bị dùng/bận. Không bao giờ in token. Thông báo bằng tiếng Việt.

**Tự chuyển khi hết limit:** `aisw hook install` rồi chạy Claude bằng `aisw claude <tên>`. Khi Claude báo `rate_limit`, hook ghi cờ; `aisw claude` đợi 3 giây, tắt Claude, ghi nhớ tài khoản vừa hết limit, chọn tài khoản kế tiếp (bỏ qua tài khoản cần đăng nhập lại hoặc còn hết limit; ưu tiên tài khoản sắp reset, rồi tài khoản còn nhiều hạn mức nhất) và mở lại với `--continue`. Không còn lựa chọn thì dừng với mã 5. Ứng dụng giao diện làm phần tương đương: nút **Gắn hook** ở Cài đặt, nhãn "Hết limit" trên tài khoản và thanh gợi ý chuyển sang tài khoản kế tiếp (không tự chuyển khi không có `aisw claude` giám sát). Trên macOS (chế độ thư mục riêng) mỗi tài khoản có lịch sử trò chuyện riêng nên `--continue` sau khi chuyển không nối được cuộc trò chuyện cũ. Giới hạn: chỉ kiểm chứng với lỗi 429 giả lập, chưa với limit theo gói thật của Anthropic (chưa biết hook nhận đúng `rate_limit` hay giá trị khác); lỗi 429 tạm thời cũng có thể kích hoạt chuyển.

**Vì sao `run` được khuyên dùng hơn `use`:** `run` để chính CLI tự đăng nhập và tự làm mới token trong thư mục cấu hình riêng của tài khoản (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`), nên không tranh nhau với tài khoản chính và không phụ thuộc cách CLI lưu token ở từng hệ điều hành. Token được làm mới trong thư mục đó sẽ tự chép ngược về profile (cả ứng dụng lẫn CLI). `use` hoán đổi file đăng nhập nên **chưa hỗ trợ macOS** (Claude Code lưu token trong Keychain ở đó).

## Chạy từ mã nguồn (dành cho người phát triển)

```
cd tools/ai-switch
npm ci
npm start             # bản Electron, tiện sửa giao diện
npm run tauri:build   # bản phát hành (cần Rust)
```

Kiểm thử: `npm test` (đơn vị, CLI giả, không đụng token thật); `npm run rust:parity` (bản Rust chạy cùng bộ test); `npm run e2e:tauri` (đi qua từng nút trong ứng dụng thật bằng dữ liệu giả); `npm run smoke:tauri`. Chưa tự động hoá: bấm biểu tượng ở khay, thông báo hệ điều hành, hộp chọn file và trình duyệt thật.

## Tự dựng bộ cài (dành cho người phát hành)

| Hệ điều hành | Lệnh (chạy trên chính hệ điều hành đó) | Kết quả |
|---|---|---|
| Windows | `npm run tauri:build` | `dist-tauri/AI-Switch-Setup-<phiên bản>-x64.exe` và `aisw-<phiên bản>-x64.exe` |
| macOS | `npm run tauri:build` | `dist-tauri/AI-Switch-<phiên bản>-universal.dmg` (ký tạm), `app-de-ky.tar.gz` và `aisw-<phiên bản>-macos-universal` |
| Linux | `npm run tauri:build` | `.deb`, `.AppImage` và `aisw-<phiên bản>-linux-<x64\|arm64>` |
| Ký và notarize macOS (chạy được cả trên Windows) | `python scripts/sign-mac.py` | `AI-Switch-<phiên bản>-universal.zip`, xem [docs/SIGNING-MAC.md](docs/SIGNING-MAC.md) |

Quy trình phát hành đầy đủ (kiểm tra, dựng, đưa lên Releases): [docs/RELEASE.md](docs/RELEASE.md).

## Dùng

1. **Thêm tài khoản mới:** bấm **Thêm tài khoản mới**. Một cửa sổ terminal chạy `claude auth login` và trình duyệt mở trang đăng nhập; đăng nhập xong ứng dụng tự nhận ra và tự lưu (Claude Code và Codex đăng nhập **riêng**, không đổi tài khoản đang dùng của máy). Gemini CLI đăng nhập thủ công rồi bấm "Đã đăng nhập xong". Không có trình duyệt ở máy này hoặc đăng nhập hộ người khác: dùng **"Đăng nhập hộ / máy không có trình duyệt"** (chỉ Claude Code; xem [docs/GUIDE.md](docs/GUIDE.md) về rủi ro).
2. **Đổi tài khoản:** **Chuyển sang** đổi tài khoản chính; **Chuyển và mở** đổi rồi mở CLI (ở thư mục làm việc đã đặt cho tài khoản); **Mở song song** chạy tài khoản khác ở cửa sổ riêng mà không đổi tài khoản chính (Claude Code và Codex).
3. **Biết tài khoản nào cần đăng nhập lại:** ứng dụng đọc **hạn đăng nhập thật** của Claude Code (không gọi mạng) và hiện "đăng nhập còn N ngày", cảnh báo khi còn ≤ 7 ngày hoặc đã hết. **Kiểm tra đăng nhập** (một tài khoản) và **Kiểm tra tất cả** gửi một prompt "hi" thật bằng token của tài khoản đó và chỉ chạy khi bạn bấm. Có thể bật thông báo nhắc trước khi hết hạn.
4. **Mỗi dòng** có một nút chính (Chuyển sang hoặc Đăng nhập lại); các thao tác khác trong menu ⋯: nhãn và ghi chú, ghim, thư mục làm việc, đổi tên, xoá. **Xoá có thể hoàn tác trong 30 phút** (nút Hoàn tác hoặc "Khôi phục…"). Có tìm kiếm khi từ 6 tài khoản và nút sắp xếp theo tên hoặc gần đây.
5. **Cập nhật phiên đăng nhập** lưu lại phiên mới nhất của tài khoản đang dùng (refresh token có thể đã xoay) hoặc tạo profile cho tài khoản mới.
6. **Cài đặt** (thanh bên): giao diện sáng/tối/theo thiết bị, ngôn ngữ, báo bản mới, khay hệ thống, tự mở cùng máy tính, theo dõi mức đã dùng trực tiếp, nhắc hết hạn, báo cáo chẩn đoán và nút báo lỗi lên GitHub.

### Tab "Đồng bộ giao diện"

Xuất `statusline.js`, mod `status-panel` và theme ra một file JSON, mang sang máy kia rồi nhập. File **không** chứa token, `settings.json` nguyên bản hay dữ liệu ticket (`panel-status.json`). Đường dẫn thư mục người dùng đổi tự động theo từng máy. Khi nhập, ứng dụng liệt kê file sẽ ghi và hỏi xác nhận; file cũ được sao lưu với đuôi `.bak-<thời gian>`.

## Nơi lưu

| | Đăng nhập đang dùng | Profile đã lưu |
|---|---|---|
| Claude Code | `~/.claude/.credentials.json` + `oauthAccount` trong `~/.claude.json` | `~/.claude-profiles/<tên>/` |
| Codex | `~/.codex/auth.json` (hoặc `CODEX_HOME`) | `~/.codex-profiles/<tên>/` |
| Gemini CLI | `~/.gemini/oauth_creds.json` + `google_accounts.json` | `~/.gemini-profiles/<tên>/` |

**Giới hạn hiện tại:**
- Chỉ dùng tài khoản đăng nhập, chưa hỗ trợ khoá API. Codex cần lưu đăng nhập dạng file.
- Trên macOS mỗi tài khoản Claude có thư mục đăng nhập riêng (token nằm trong Keychain), nên không có nút **Chuyển sang** mà mở Claude bằng tài khoản đã chọn.
- Đã chạy với tài khoản thật trên Windows: kiểm tra "hi", mức đã dùng, theo dõi trực tiếp. Chưa thử với tài khoản thật: tự chuyển khi hết limit và đăng nhập hộ. Trên macOS và Linux mới qua kiểm tra tự động (phần Intel chạy giả lập trên máy chip Apple), danh sách cần thử tay ở [docs/MAC-CHECKLIST.md](docs/MAC-CHECKLIST.md).
- Linux: khay cần môi trường có hỗ trợ (GNOME cần tiện ích AppIndicator); bảng mức đã dùng mở từ menu của khay.
- Gemini chưa có số liệu mức đã dùng. Danh sách đầy đủ ở [docs/HANDOVER.md](docs/HANDOVER.md).

## Icon

Chữ X của OneX (lấy từ `onex-erp/public/Logo Xb_App Icon.svg`, bỏ chữ "b" của Xbots) kèm huy hiệu hai mũi tên. Mỗi tool trong `onex-tools` là một ứng dụng riêng: dùng chung chữ X, đổi huy hiệu theo tool. Gốc là `assets/icon.svg`; `npm run icons` sinh lại `icon.png`, `icon.ico`. Icon giao diện ở `renderer/icons.js`.

## Bảo mật

- Token **không bao giờ** sang giao diện: tiến trình chính chỉ trả email, gói và tên profile.
- Giao diện chạy trong CSP chặt, chỉ gọi được các lệnh của ứng dụng. **Mặc định ứng dụng không dùng mạng.** Chỉ khi bạn bật "Báo bản mới" thì hỏi trang phát hành công khai của GitHub (không gửi dữ liệu của bạn); nút "Báo lỗi" mở trang tạo issue (bạn tự dán báo cáo đã che); đăng nhập và kiểm tra thật do chính CLI (`claude`) thực hiện, ứng dụng không tự gọi dịch vụ của Anthropic/OpenAI/Google.
- Tên profile chỉ gồm chữ, số, `_ . -`, không bắt đầu bằng dấu chấm (chặn `..`).
- Đăng nhập mới dùng thư mục tạm riêng, xoá ngay sau khi lưu; thư mục dở dang quá 24 giờ được dọn.
- **Không commit** `~/.claude-profiles`, `~/.codex-profiles`, `~/.gemini-profiles` hay file xuất giao diện.
- **Điều khoản nhà cung cấp:** đã đọc điều khoản của Anthropic, OpenAI, Google và tóm tắt ở [docs/POLICY.md](docs/POLICY.md). Điểm chính: chỉ dùng cho tài khoản của chính bạn; Anthropic không cho bên thứ ba lưu thông tin đăng nhập Claude.ai (chế độ thư mục riêng không lưu token, chế độ chép file thì có); Google coi việc dùng OAuth của Gemini CLI trong phần mềm bên thứ ba là vi phạm (công cụ không gọi API của Google, chỉ chép file cho chính `gemini` dùng, vẫn là vùng xám).
