# AI Switch: quy trình phát hành

Dành cho người phát hành (xem thêm `HANDOVER.md`).

## Trước khi phát hành

1. **Cập nhật phiên bản** theo SemVer trong `package.json` và thêm mục `## x.y.z - YYYY-MM-DD` vào đầu `CHANGELOG.md`.
2. `npm test` phải qua toàn bộ.
3. `node scripts/contrast.js` phải báo "Tất cả đạt" nếu có đổi màu.
4. `npm run release:check` (không thẻ) phải đạt.
5. **Thử trên máy thật** theo `HANDOVER.md` mục 8, đặc biệt nếu đổi health check hoặc đăng nhập. Ghi phiên bản Claude Code đã thử; nếu khác `2.1.x`, cập nhật `compat.js: TESTED` sau khi thử.

## Dựng bản Windows (Tauri, từ 0.5.0)

Cần Rust (rustup), Node 20+, MSVC Build Tools và WebView2 (có sẵn trên Windows 11).

```
npm ci
npm test && npm run release:check
npm run tauri:build          # -> dist-tauri/AI-Switch-Setup-<phiên bản>-x64.exe
npm run smoke:tauri && npm run e2e:tauri
# cài thử: AI-Switch-Setup-<v>-x64.exe /S /D=<thư mục tạm>; chạy e2e vào file đã cài; gỡ bằng uninstall.exe /S
$env:GITHUB_TOKEN = (gh auth token); npm run release:publish -- ai-switch-vX.Y.Z --dir dist-tauri
```

`release:check` kiểm cả `rust/Cargo.toml` và `rust/app/tauri.conf.json` khớp `package.json`. Bản Electron (mục dưới) còn dùng cho macOS.

## Dựng và tự kiểm tra (Electron)

```
npm ci
npm run dist:win        # Windows: dist/AI-Switch-Setup-<phiên bản>.exe
npm run smoke           # mở bản ĐÓNG GÓI với dữ liệu giả, đọc lại giao diện
```

`npm run smoke` chặn đúng loại lỗi mà chạy từ mã nguồn không thấy (ví dụ thiếu file trong gói làm ứng dụng chết ngay khi mở, như đã xảy ra với `health.js`). Nó cần máy có màn hình. Nếu thất bại, **không phát hành**.

macOS: `npm run dist:mac` chỉ chạy được trên macOS; chưa có quy trình đã kiểm chứng (xem "Việc chưa làm").

## Đưa bộ cài lên Releases (để người dùng tải về, không cần clone hay build)

Người dùng tải file ở trang **Releases** của repo (README đã hướng dẫn). Mỗi bản phát hành là một release theo thẻ `ai-switch-vX.Y.Z`, gồm file cho từng hệ điều hành và file băm SHA256 riêng cho từng hệ điều hành (`SHA256SUMS-windows.txt`, `SHA256SUMS-macos.txt`). Release được đánh dấu **tiền phát hành** vì chưa ký số.

> **Repo này công khai**: file trên Releases ai cũng tải được, kể cả người ngoài công ty.

### Kết nối Codemagic (làm một lần, cần người có quyền trên repo và tài khoản Codemagic)
1. Codemagic → **Add application** → GitHub → chọn `OneXApis/onex-tools` → kiểu cấu hình **codemagic.yaml** (file ở thư mục gốc repo).
2. **Kiểm chứng macOS trước khi phát hành:** chọn workflow `ai-switch-mac-verify` → **Start new build**. Không cần token. Kết quả nằm ở artifact `report/*.txt` (test, Claude Code trên macOS, dựng dmg, smoke, e2e). Bước này cho biết trên Mac thật cái gì chạy được.
3. **Để phát hành:** tạo nhóm biến **bí mật** `github_release` chứa `GITHUB_TOKEN` (token chi tiết, chỉ repo này, quyền **Contents: Read and write**) rồi bỏ chú thích hai dòng `groups` trong `codemagic.yaml`. Không dán token vào chat, file hay commit.
4. Gắn thẻ `ai-switch-v<phiên bản>` và đẩy thẻ: `ai-switch-win` và `ai-switch-mac` cùng chạy và bổ sung file vào một release.

**Giới hạn của CI:** máy Codemagic không đăng nhập tài khoản Claude, nên CI **không thể** kiểm chứng việc Claude Code lưu token vào Keychain hay đăng nhập thật trên macOS; phần đó vẫn cần một người dùng Mac thử tay.

### Cách 1: qua Codemagic (khuyến nghị, có cả macOS)

Làm một lần:
1. Thêm repo `OneXApis/onex-tools` vào Codemagic.
2. Tạo nhóm biến **bí mật** `github_release` chứa `GITHUB_TOKEN` (token chi tiết, chỉ repo này, quyền **Contents: Read and write**), rồi bỏ chú thích hai dòng `groups` trong `codemagic.yaml`. Không bao giờ dán token vào chat, file hay commit; nếu lỡ lộ, thu hồi và tạo lại.

Mỗi lần phát hành:
1. Merge vào `main`, đảm bảo phiên bản và `CHANGELOG.md` đúng.
2. Gắn thẻ `ai-switch-v<phiên bản>` và đẩy thẻ. Hai quy trình chạy song song: `ai-switch-win` (exe) và `ai-switch-mac` (dmg, zip). Mỗi quy trình: `npm ci`, `npm test`, `npm run release:check` (thẻ phải khớp `package.json` và có mục CHANGELOG), dựng, `npm run smoke`, `npm run release:publish`.
3. `release:publish` tạo release (nếu chưa có) hoặc **bổ sung** vào release có sẵn, xoá file trùng tên rồi tải lại, kèm file băm của hệ điều hành đó. Không có `GITHUB_TOKEN` thì bước này tự bỏ qua và bản dựng vẫn thành công (file ở artifact của Codemagic).
   Mỗi hệ điều hành ghi file băm riêng nên hai quy trình không ghi đè nhau.

### Cách 2: thủ công (khi chưa có Codemagic, chỉ có Windows nếu làm trên Windows)

```
npm ci && npm test && npm run release:check
npm run dist:win
npm run smoke
# Windows PowerShell (token lấy từ gh đã đăng nhập, không in ra):
$env:GITHUB_TOKEN = (gh auth token); npm run release:publish -- ai-switch-vX.Y.Z; Remove-Item Env:GITHUB_TOKEN
```
Cùng đoạn mã với CI (đã có test): tạo release **tiền phát hành** nếu chưa có, hoặc bổ sung vào release có sẵn.

### Kiểm tra định kỳ tuỳ chọn Claude Code
Quy trình `ai-switch-cli-compat` cài Claude Code mới nhất và chạy `node scripts/check-cli-flags.js`. Đặt lịch hằng đêm trong giao diện Codemagic (App settings, Build triggers, Scheduled builds). Thất bại nghĩa là một tuỳ chọn mà health check hoặc đăng nhập dùng đã biến mất; sửa `health.js` rồi cập nhật `compat.js`. Chạy tay: `npm run cli:check`.

### Giới hạn đã biết

- **Chưa từng chạy trên Codemagic.** `codemagic.yaml` mới được viết, chưa kiểm tra bằng trình soạn YAML của Codemagic.
- **macOS chưa từng được dựng.** `npm run dist:mac` chưa chạy lần nào; Claude Code trên macOS chạy ở chế độ thư mục riêng (thử nghiệm, chưa kiểm chứng trên Mac thật). Bản macOS (nếu dựng được) **chưa ký số/notarize**.
- Bước smoke cần máy có màn hình để chụp cửa sổ; ở macOS đặt `ignore_failure` vì chưa biết có chạy được không.

## Việc chưa làm (cần thứ bên ngoài)

| Việc | Cần |
|---|---|
| **Ký số Windows** (hết cảnh báo SmartScreen) | Chứng chỉ ký mã; khai báo `CSC_LINK`, `CSC_KEY_PASSWORD` trong nhóm biến Codemagic, bỏ `CSC_IDENTITY_AUTO_DISCOVERY` |
| **macOS** (dmg, ký, notarize) | Máy Mac hoặc Codemagic Mac; chứng chỉ Developer ID + tài khoản Apple để notarize. Claude Code trên Mac dùng chế độ thư mục riêng (chưa kiểm chứng) |
| **Tự cập nhật** (`electron-updater`) | Nơi lưu bản phát hành có thể tải (GitHub Releases công khai hoặc máy chủ riêng) và bản đã ký |
| **Quyết định theo [POLICY.md](POLICY.md)** (đã đọc điều khoản; còn 3 quyết định về chép file đăng nhập Claude/Gemini/Codex) | Người có thẩm quyền của công ty |
| **Mã hoá profile khi lưu** (`safeStorage`) | Quyết định bỏ tương thích với CLI `cswitch` (dùng chung thư mục profile dạng file thường) |

## Khi phát hiện lỗi sau phát hành

1. Xin người dùng **báo cáo chẩn đoán** (Cài đặt → Báo cáo chẩn đoán); báo cáo đã che dữ liệu nhạy cảm.
2. Tái hiện bằng dữ liệu giả (`AI_SWITCH_HOME`, `AI_SWITCH_ALLOW_TEST_HOOKS=1`, xem HANDOVER).
3. Sửa, thêm test, tăng phiên bản vá (`x.y.z+1`), phát hành lại theo các bước trên.
