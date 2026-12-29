# AI Switch: tài liệu bàn giao

Ứng dụng desktop (Electron) để lưu và chuyển nhanh tài khoản **Claude Code, Codex, Gemini CLI**, đăng nhập tài khoản mới ngay trong ứng dụng, và đồng bộ giao diện Claude Code giữa hai máy. Giao diện có sáng/tối/theo thiết bị và tiếng Việt/tiếng Anh. Mỗi tool trong `onex-tools` là **một ứng dụng riêng**; AI Switch là tool đầu tiên có giao diện.

Liên quan: `tools/claude-switch` (bản dòng lệnh `cswitch`/`cc`, dùng chung định dạng profile Claude).

## 1. Cấu trúc thư mục

| File | Vai trò |
|---|---|
| `main.js` | Tiến trình chính Electron: cửa sổ, IPC, mở terminal, hộp thoại hệ thống |
| `preload.js` | Cầu nối an toàn (`contextBridge`): chỉ phơi các hàm `window.api.*` |
| `core.js` | Logic lưu/chuyển/đăng nhập tài khoản cho 3 nhà cung cấp. **Không phụ thuộc Electron**, test được bằng Node |
| `uisync.js` | Xuất/nhập cấu hình giao diện Claude Code. Không phụ thuộc Electron |
| `errors.js` | `fail(code, message, params)`: lỗi có mã để giao diện dịch |
| `renderer/` | Giao diện: `index.html`, `style.css` (token màu), `app.js`, `i18n.js` (bảng chữ vi/en), `theme-init.js`, `icons.js` |
| `assets/` | `icon.svg` (gốc), `icon.png`, `icon.ico` (sinh ra) |
| `scripts/gen-icons.js` | Sinh `icon.png`/`icon.ico` từ `icon.svg` bằng Electron |
| `test/` | `node:test`: `core`, `uisync`, `i18n` |

## 2. Kiến trúc

```
renderer (không có Node)  --window.api-->  preload  --ipcRenderer.invoke-->  main  -->  core.js / uisync.js
```

- Mọi kênh IPC trả `{ ok: true, data }` hoặc `{ ok: false, error, code, params }`. Giao diện dịch lỗi theo `code` (`err.<code>` trong `i18n.js`); `error` (tiếng Việt) là dự phòng.
- Kênh: `providers`, `overview`, `save`, `dedupe-plan`, `dedupe`, `use`, `sync`, `rename`, `remove`, `launch`, `login-start`, `login-status`, `login-save` (tham số `relogin`), `login-cancel`, `ui-export`, `ui-import-pick`, `ui-import-apply`.
- Xác nhận (xoá, dọn trùng, nhập giao diện) là hộp thoại **trong ứng dụng** (`<dialog>`, theo theme và ngôn ngữ, Esc để huỷ), không dùng hộp thoại hệ thống. Nhập giao diện gồm hai bước: `ui-import-pick` (chọn file, trả danh sách file sẽ ghi) rồi `ui-import-apply` (kèm mã phiên).
- `main.js` kiểm tra mọi đối số (tên nhà cung cấp theo danh sách cố định, tên profile theo regex) trước khi gọi `core`.

## 3. Dữ liệu và nơi lưu

| | Đăng nhập đang dùng | Profile đã lưu |
|---|---|---|
| Claude Code | `~/.claude/.credentials.json` + khối `oauthAccount` trong `~/.claude.json` (hoặc `CLAUDE_CONFIG_DIR`) | `~/.claude-profiles/<tên>/` (cùng định dạng với `cswitch`) |
| Codex | `~/.codex/auth.json` (hoặc `CODEX_HOME`) | `~/.codex-profiles/<tên>/` |
| Gemini CLI | `~/.gemini/oauth_creds.json` + `google_accounts.json` | `~/.gemini-profiles/<tên>/` |

- Profile gồm file đăng nhập + `oauthAccount.json` (Claude) hoặc `account.json` (Codex, Gemini) + `.synced` (mốc lưu).
- **Chuyển tài khoản** (`use`): ghi ngược token mới nhất vào profile đang active (refresh token có thể đã xoay), rồi chép profile đích vào chỗ đăng nhập đang dùng. Với Claude còn cập nhật `oauthAccount` trong `.claude.json` (có `.cswitch.bak`).
- **Đăng nhập mới** (`login-start`): tạo thư mục tạm `<store>/.pending/<12 hex>` và mở terminal chạy `claude` (hoặc `codex login`) với `CLAUDE_CONFIG_DIR`/`CODEX_HOME` trỏ vào đó, nên **không đụng tài khoản chính**. Ứng dụng hỏi `login-status` mỗi 2 giây; khi thấy tài khoản thì cho đặt tên và `login-save` (chép sang profile, **xoá thư mục tạm**). Thư mục tạm quá 24 giờ bị dọn khi khởi động. Gemini không có chế độ riêng: đăng nhập thẳng ở tài khoản chính rồi bấm "Tôi đã đăng nhập xong".
- **Mở song song** (`cc -s` cũ): thư mục config riêng `<profile>/side` (Claude, Codex).
- Cài đặt giao diện (theme, ngôn ngữ) lưu ở `localStorage` của ứng dụng (`aisw.prefs`).

### Tình trạng đăng nhập và bản trùng

- `list()` trả thêm `health` cho mỗi profile, đánh giá **ngoại tuyến** (không gọi mạng, vì làm mới token sẽ xoay refresh token và có thể làm hỏng bản của CLI): `relogin` (file thiếu, hỏng, hoặc không có refresh token) báo đỏ và có nút **Đăng nhập lại**; `check` (lưu quá 30 ngày chưa làm mới) báo vàng; còn lại là `ok`. Ứng dụng **không** biết được token đã bị thu hồi phía máy chủ, chỉ biết khi CLI báo lỗi.
- Profile cùng một tài khoản (cùng mã tài khoản) được **gom thành một thẻ**: giữ bản đang dùng, nếu không thì bản lưu mới nhất; tên còn lại hiện ở "Cũng lưu thành". Nút "Dọn bản trùng" xoá các bản thừa sau khi xác nhận. `save()` từ chối lưu một tài khoản dưới tên thứ hai. CLI `cswitch` cũ cho phép việc này nên dữ liệu cũ có thể còn bản trùng.
- **Đăng nhập lại** dùng chính luồng đăng nhập mới nhưng ghi đè đúng profile, và **từ chối nếu đăng nhập nhầm tài khoản khác** (`wrongAccount`).
- Với Claude Code, một profile chỉ có `mcpOAuth` (không có `claudeAiOauth`) bị coi là thiếu phiên làm mới và báo cần đăng nhập lại.

## Thiết kế giao diện (từ bản redesign)

Tham chiếu: Slack/Docker Desktop (thanh bên + danh sách), Linear (phân tầng bằng độ sáng, "đừng tranh sự chú ý khi chưa xứng đáng"), Windows Settings (danh sách + chi tiết).

- **Khung:** thanh bên trái 84 px (Claude, Codex, Gemini, Đồng bộ, Cài đặt; icon + chữ, không dùng tooltip gốc) và vùng nội dung. Tiêu đề, tài khoản đang dùng, ô tìm (chỉ hiện khi từ 6 tài khoản), "Cập nhật phiên đăng nhập" và "Thêm tài khoản mới" **đứng yên**; chỉ danh sách cuộn. Cửa sổ ≤ 760 px thu thanh bên còn icon; ≤ 560 px nút cao 44 px.
- **Dòng tài khoản** thay cho thẻ: avatar, tên + nhãn trạng thái (chữ + chấm màu), email/gói/lần lưu. **Một hành động chính** ("Chuyển sang" hoặc "Đăng nhập lại" màu cam), phần còn lại trong menu ⋯ (`role=menu`, mũi tên/Home/End, Esc, trả focus). Dòng cần chú ý có vạch màu bên trái và được xếp lên đầu; một dải tóm tắt duy nhất thay cho nhiều banner.
- **Cài đặt** (theme theo thiết bị/sáng/tối, ngôn ngữ vi/en) là hộp thoại mở từ thanh bên, không chiếm thanh trên.
- **Màu:** token trong `renderer/style.css`. Nền tối trung tính, phân tầng `--bg/--s1/--s2/--s3` bằng độ sáng, ít viền. Cam OneX `#ff910b` chỉ cho nút chính (chữ `#1a1204`, 8,2:1), vạch chọn và focus; ở chế độ sáng, cam dùng làm viền/chữ là `#b45309` (`--ink`). Trạng thái luôn có chữ hoặc icon, không chỉ màu.
- **Đã đo (`node scripts/contrast.js`, 19 cặp màu × 2 chế độ + 8 màu avatar):** chữ ≥ 4,5:1, viền ô nhập/focus/vạch ≥ 3:1. Khi đổi màu phải đo lại; hai cặp từng không đạt ở chế độ sáng (nhãn xanh, nhãn vàng) đã được đậm lên.
- **Bài học:** class `check` của ô tick trong hộp thoại từng trùng với class trạng thái của dòng (đổi khoảng cách); dùng tiền tố `st-` cho trạng thái dòng. CSP chặn thuộc tính `style`, đặt màu avatar bằng `el.style`.

## 4. Bảo mật (bất biến, đừng phá)

1. Token **không bao giờ** sang renderer. Mọi hàm công khai của `core` chỉ trả email, gói, tên profile.
2. Renderer: `contextIsolation`, `sandbox`, tắt `nodeIntegration`, CSP `default-src 'none'; script-src 'self'; style-src 'self'`, chặn điều hướng/cửa sổ mới, từ chối mọi quyền trình duyệt. Không dùng mạng. **Không dùng `innerHTML` với dữ liệu**; không đặt `style=` bằng thuộc tính (CSP chặn), dùng `el.style.x`.
3. Tên profile `^(?!\.)[\w.-]{1,64}$` (chặn `..`). Mã phiên đăng nhập `^[a-f0-9]{12}$`.
4. Nhập giao diện chỉ ghi vào danh sách đường dẫn cho phép dưới `~/.claude` (`statusline.js`, `mods/status-panel/**`), tối đa 1 MB, hỏi xác nhận, sao lưu `.bak-<giờ>`; chỉ chạm `theme` (và `statusLine` nếu người dùng tick và máy chưa có) trong `settings.json`.
5. File token ghi nguyên tử, quyền `0600` (nơi hệ điều hành hỗ trợ). Không commit `~/.claude-profiles`, `~/.codex-profiles`, `~/.gemini-profiles`, file xuất giao diện.
6. Lệnh mở terminal chỉ lấy từ danh sách cố định (`claude`, `codex login`, `gemini`), không ghép chuỗi từ người dùng.
7. Gemini: điều khoản của Gemini CLI không cho dùng phần mềm bên thứ ba để lấy/dùng lại OAuth của nó. Công cụ chỉ chép file đăng nhập của chính người dùng cho chính CLI đó dùng.

## 5. Chạy, test, đóng gói

```
cd tools/ai-switch
npm install          # lần đầu; nếu thiếu file chạy Electron: node node_modules/electron/install.js
npm start            # chạy ứng dụng
npm test             # 24 test, dùng thư mục tạm và dữ liệu giả
npm run icons        # sinh lại icon.png/icon.ico từ assets/icon.svg
npm run dist:win     # Windows: dist/AI-Switch-Setup-<version>.exe (NSIS)
npm run dist:mac     # macOS: dist/AI-Switch-<version>-universal.dmg và .zip (CHỈ chạy được trên macOS)
```

- **Mỗi hệ điều hành phải tự đóng gói trên chính nó** (macOS không build được trên Windows). Hiện CI GitHub-hosted của tổ chức không chạy được (hết quota), nên đóng gói thủ công trên máy Windows và máy Mac.
- **Chưa ký số** cả hai bản: Windows hiện SmartScreen ("Windows đã bảo vệ PC của bạn" → Thông tin thêm → Vẫn chạy); macOS Gatekeeper chặn ("không thể xác minh nhà phát triển"): chuột phải vào app → Mở, hoặc `xattr -dr com.apple.quarantine "/Applications/AI Switch.app"`. Muốn hết cảnh báo cần chứng chỉ ký (Windows code signing, Apple Developer ID + notarize), chưa có.
- Kiểm thử giao diện bằng ảnh chụp (chỉ dùng khi phát triển): `AI_SWITCH_HOME=<thư mục giả>` đổi thư mục người dùng (và `userData`), `AI_SWITCH_SHOT=<file.png>` chụp rồi thoát, `AI_SWITCH_THEME=dark|light`, `AI_SWITCH_W/H`, `AI_SWITCH_EVAL=<js>`, `AI_SWITCH_NO_TERMINAL=1`, `AI_SWITCH_FAKE_LOGIN=<email>` (chỉ có tác dụng khi có `AI_SWITCH_HOME`). **Không đổi `USERPROFILE`**: Chromium crash.

## 6. Mở rộng

- **Thêm ngôn ngữ:** thêm một khoá vào `DICT` trong `renderer/i18n.js` (đủ mọi khoá) và nút ở `renderPrefs()`. Test `i18n.test.js` bắt thiếu khoá/tham số/mã lỗi.
- **Thêm nhà cung cấp:** thêm vào `providers` trong `core.js` (`files`, `required`, `account()`, `sideEnv`), thêm nhãn bước đăng nhập `login.steps.<id>.1/2` và icon.
- **Thêm tool khác:** tạo `tools/<tên>/` là một ứng dụng riêng. Dùng chung chữ X (xem `assets/icon.svg`, nguồn `onex-erp/public/Logo Xb_App Icon.svg`, bỏ chữ "b" của Xbots) và đổi huy hiệu theo tool.
- **Mỗi lỗi mới:** dùng `fail('maLoi', 'tiếng Việt', {tham số})` và thêm `err.maLoi` cho cả hai ngôn ngữ.

## 7. Giới hạn đã biết và việc chưa làm

- **Chưa thử với CLI thật** sau khi khôi phục token (Claude Code, Codex, Gemini). Hãy thử trên tài khoản phụ (mục 8).
- **Chỉ hỗ trợ đăng nhập bằng tài khoản (OAuth/gói).** Khoá API (Anthropic, OpenAI, Gemini), Bedrock, Vertex AI chưa hỗ trợ: cần lưu khoá an toàn (Electron `safeStorage`) và áp dụng bằng biến môi trường lúc mở, không đặt cố định cho cả máy. Chưa làm.
- **Codex** chỉ hoạt động khi CLI lưu đăng nhập dạng file (không dùng keyring của hệ điều hành).
- **macOS:** Claude Code lưu token trong Keychain nên chưa hỗ trợ; Codex/Gemini và đồng bộ giao diện dùng file nên chạy được về nguyên tắc nhưng **chưa test trên Mac**. Cũng chưa build thử `dist:mac`.
- Chưa có Linux, chưa có tự cập nhật, chưa ký số, chưa test bằng trình đọc màn hình.
- `cswitch.ps1` (CLI cũ) dùng bộ lọc tên `^[\w.-]+$` cho phép `..`; chưa sửa trong PR này.
- Ngôn ngữ mặc định theo ngôn ngữ hệ thống (`vi*` → tiếng Việt, còn lại tiếng Anh).

## 8. Checklist kiểm thử thủ công trên máy thật (cần 2 tài khoản Claude)

0. Mở ứng dụng với dữ liệu thật: tài khoản trùng phải hiện một thẻ, profile thiếu phiên làm mới phải hiện "Cần đăng nhập lại".
1. Thoát mọi phiên Claude. `npm start`, tab Claude Code.
2. Đang đăng nhập tài khoản A: bấm "Lưu ngay" → lưu thành profile `a`. Kiểm tra `claude` vẫn dùng được.
3. "Thêm tài khoản mới": cửa sổ terminal mở, đăng nhập tài khoản B trong trình duyệt. Ứng dụng phải tự hiện "Đã đăng nhập: B". Đặt tên `b`, lưu. Xác nhận tài khoản chính vẫn là A (`claude` → `/status`).
4. "Chuyển sang" `b` → mở `claude` → phải là B, không đòi đăng nhập lại. Chuyển lại `a`.
5. "Mở song song" `b` trong khi `a` đang mở: hai cửa sổ chạy hai tài khoản.
6. "Cập nhật phiên đăng nhập": không tạo profile trùng.
7. Đổi theme sáng/tối/theo thiết bị và VI/EN, đóng mở lại ứng dụng vẫn nhớ.
8. Ghi lại kết quả vào PR; nếu bước 4 đòi đăng nhập lại thì ghi rõ phiên bản Claude Code.

## 9. Lịch sử quyết định

- Mỗi tool một ứng dụng riêng (không gộp hub): tool xử lý token nên tách quyền; một hub có thể làm sau khi có ≥ 3 tool.
- Icon: chữ X của OneX + huy hiệu hai mũi tên (mẫu B). Màu nhấn giao diện vẫn vàng, chưa đổi sang cam của logo.
- Electron được chọn thay vì ứng dụng PowerShell/WPF để chạy cả Windows và macOS.
