# AI Switch: tài liệu bàn giao

Ứng dụng desktop (Electron) để lưu và chuyển nhanh tài khoản **Claude Code, Codex, Gemini CLI**, đăng nhập tài khoản mới ngay trong ứng dụng, và đồng bộ giao diện Claude Code giữa hai máy. Giao diện có sáng/tối/theo thiết bị và tiếng Việt/tiếng Anh. Mỗi tool trong `onex-tools` là **một ứng dụng riêng**; AI Switch là tool đầu tiên có giao diện.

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
| Claude Code | `~/.claude/.credentials.json` + khối `oauthAccount` trong `~/.claude.json` (hoặc `CLAUDE_CONFIG_DIR`) | `~/.claude-profiles/<tên>/` |
| Codex | `~/.codex/auth.json` (hoặc `CODEX_HOME`) | `~/.codex-profiles/<tên>/` |
| Gemini CLI | `~/.gemini/oauth_creds.json` + `google_accounts.json` | `~/.gemini-profiles/<tên>/` |

- Profile gồm file đăng nhập + `oauthAccount.json` (Claude) hoặc `account.json` (Codex, Gemini) + `.synced` (mốc lưu).
- **Chuyển tài khoản** (`use`): ghi ngược token mới nhất vào profile đang active (refresh token có thể đã xoay), rồi chép profile đích vào chỗ đăng nhập đang dùng. Với Claude còn cập nhật `oauthAccount` trong `.claude.json` (có bản sao `.cswitch.bak`).
- **Đăng nhập mới** (`login-start`): tạo thư mục tạm `<store>/.pending/<12 hex>` và mở terminal chạy `claude` (hoặc `codex login`) với `CLAUDE_CONFIG_DIR`/`CODEX_HOME` trỏ vào đó, nên **không đụng tài khoản chính**. Ứng dụng hỏi `login-status` mỗi 2 giây; khi thấy tài khoản thì cho đặt tên và `login-save` (chép sang profile, **xoá thư mục tạm**). Thư mục tạm quá 24 giờ bị dọn khi khởi động. Gemini không có chế độ riêng: đăng nhập thẳng ở tài khoản chính rồi bấm "Tôi đã đăng nhập xong".
- **Mở song song** (`cc -s` cũ): thư mục config riêng `<profile>/side` (Claude, Codex).
- Cài đặt giao diện (theme, ngôn ngữ) lưu ở `localStorage` của ứng dụng (`aisw.prefs`).

### Tình trạng đăng nhập: ba tầng, nói rõ cái nào chắc, cái nào đoán

1. **Cấu trúc file (chắc chắn, ngoại tuyến, miễn phí).** `list()` trả `health`: file thiếu/hỏng/không có refresh token → `relogin`.
2. **Hạn đăng nhập thật (chắc chắn về hạn, ngoại tuyến, miễn phí).** Claude Code ghi `claudeAiOauth.refreshTokenExpiresAt` (ms), trượt khoảng 28 ngày kể từ lần làm mới gần nhất (`claude auth status --json` báo cùng giá trị ở `loginExpiresAt`). Đã hết hạn → `relogin` (`expired`); còn ≤ 7 ngày → `check` (`expiring`, kèm số ngày, gợi ý dùng một lần để gia hạn); còn lại hiện "đăng nhập còn N ngày". Tài khoản **đang dùng** đọc file đang dùng thật (CLI làm mới ở đó, bản trong profile có thể cũ). Codex/Gemini chưa có hạn nên chỉ có heuristic "lưu quá 30 ngày chưa làm mới".
3. **Kiểm tra thật bằng một prompt "hi" (health check, chỉ khi người dùng bấm).** `healthCheck(p, name)` chạy `claude -p "hi" --output-format json --model haiku --tools "" --no-session-persistence --disable-slash-commands --strict-mcp-config --setting-sources project` rồi phân loại bằng `health.js: classifyCheck`: `ok` / `limited` (đăng nhập tốt, hết hạn mức) / `relogin` (máy chủ từ chối) / `unknown` (mạng, quá 60 giây, không có CLI; **không kết luận là hỏng**). Kết quả lưu ở `<profile>/.check.json`, hiệu lực 24 giờ và tự mất hiệu lực khi profile được lưu/đăng nhập lại sau đó.
   - Profile **không phải tài khoản đang dùng**: chạy trong thư mục cấu hình tạm chỉ có file đăng nhập của nó, cwd là thư mục trống, môi trường đã bỏ `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN`/`CLAUDE_CODE_OAUTH_TOKEN`/Bedrock/Vertex/`CLAUDE_CONFIG_DIR` (nếu không sẽ che mất trạng thái đăng nhập thật). Nếu Claude Code **xoay refresh token** thì file mới được chép ngược vào profile (nếu hợp lệ); không chép khi bị từ chối. Thư mục tạm chứa bản sao token nên được xoá có thử lại và quét lại khi khởi động (`sweepTemp`).
   - Tài khoản **đang dùng**: chạy trên cấu hình thật (CLI tự quản lý file, không ghi đè file đang dùng), rồi `sync()` về profile.
   - **Chi phí:** mỗi lần là một lượt rất nhỏ trong hạn mức của tài khoản đó; "Kiểm tra tất cả" có hộp xác nhận nêu rõ và chạy lần lượt từng tài khoản. Không bao giờ tự chạy khi mở ứng dụng. Chỉ một lượt kiểm tra tại một thời điểm (`checkBusy`).
   - **Chưa từng chạy với token thật** trong lúc phát triển (test dùng Claude giả `test/fake-claude.js`). Các mẫu thông báo lỗi trong `classifyCheck` là suy đoán từ thông báo phổ biến của Claude Code, nên khi gặp trường hợp "từ chối" mà ứng dụng báo `unknown/other`, hãy bổ sung mẫu.

### Bản trùng

- Profile cùng một tài khoản (cùng mã tài khoản) được **gom thành một dòng**: giữ bản đang dùng, nếu không thì bản lưu mới nhất; tên còn lại hiện ở "Cũng lưu thành". "Dọn bản trùng" xoá các bản thừa sau khi xác nhận. `save()` và đăng nhập mới từ chối lưu một tài khoản dưới tên thứ hai (so theo mã tài khoản **và theo email không phân biệt hoa thường**). Dữ liệu cũ có thể còn bản trùng.
- Xoá profile / dọn trùng là **nguyên khối** (đổi tên rồi mới xoá). Nếu có cửa sổ đang giữ file bên trong thì bị chặn (`inUse`) chứ không xoá nửa chừng.

### Đăng nhập tài khoản mới và đăng nhập lại (đã làm cho tiện)

- **Một lần bấm** "Thêm tài khoản mới": mở trình duyệt tới trang đăng nhập bằng `claude auth login` (Codex: `codex login`) trong thư mục cấu hình tạm, **bỏ qua các bước chọn giao diện/onboarding** của `claude` tương tác. Cửa sổ terminal kèm theo **tự đóng khi thành công, giữ lại khi lỗi** để đọc (`cmd /c "... & if errorlevel 1 pause"`).
- Ứng dụng **tự nhận ra** khi đăng nhập xong rồi **tự lưu** với tên gợi ý từ email, không trùng (`an`, `an-2`...); dòng mới được cuộn tới và nháy nhẹ. Không còn bước nhập tên bắt buộc; đổi tên bằng menu ⋯.
- **Đăng nhập lại** gọi `claude auth login --email <email của profile>` nên trang đăng nhập **điền sẵn đúng email**; ghi đè đúng profile và từ chối nếu đăng nhập nhầm tài khoản (`wrongAccount`).
- Nếu sau ~40 giây chưa nhận ra, hiện nút "Thử cách khác" chạy `claude` tương tác như bản cũ (dự phòng).
- **Chưa kiểm chứng:** chưa chạy `claude auth login` thật. Ứng dụng nhận ra đăng nhập khi trong thư mục tạm có `.credentials.json` **và** `.claude.json` chứa `oauthAccount`; nếu `auth login` không ghi `oauthAccount` thì sẽ không nhận ra và nút "Thử cách khác" là lối thoát. Cần thử một lần trên máy thật (mục 8).
- Email truyền vào lệnh được kiểm tra chặt (`EMAIL_RE`) và mọi tham số lệnh phải khớp `^[\w@.+:=\\/-]+$` trước khi ghép vào cửa sổ terminal (chống chèn lệnh).
## Vận hành và hỗ trợ cho team

- **Nhật ký** (`log.js`): `<userData>/logs/ai-switch.log`, xoay vòng (512 KB, giữ 3 bản cũ). **Mọi dòng đi qua `redact()` trước khi ghi ra đĩa**: che `sk-ant-…`, token GitHub, JWT, `Bearer …`, giá trị của `accessToken/refresh_token/api_key/password…`, email (`a***@congty.vn`), chuỗi dài giống khoá (≥ 32 ký tự) và thư mục người dùng (`~`). Ghi: khởi động, lỗi IPC (mã và thông báo), kết quả health check (chỉ trạng thái), bắt đầu/lưu đăng nhập (không kèm email), lỗi không bắt được. Nhật ký không bao giờ được làm hỏng ứng dụng (mọi lỗi ghi bị nuốt).
- **Báo cáo chẩn đoán** (`diagnostics.js`, Cài đặt → Báo cáo chẩn đoán): phiên bản ứng dụng/Electron/hệ điều hành, phiên bản CLI, **số lượng** profile theo trạng thái (không kèm email), 80 dòng nhật ký gần nhất; che lần nữa trước khi trả về, khi sao chép và khi lưu. Người dùng đọc lại rồi gửi.
- **Tương thích CLI** (`compat.js`): chạy `<lệnh> --version` (đối số cố định, nhớ 5 phút) và so với `TESTED` (Claude Code đã thử với 2.1.x). Thiếu lệnh → ghi chú "không tìm thấy"; phiên bản lạ → ghi chú "chưa được thử, hãy gửi chẩn đoán". **Chỉ cảnh báo, không chặn.** Sau khi thử một phiên bản mới, cập nhật `TESTED`.
- **Biến kiểm thử trong bản cài** (`hooks.js`): bản cài xoá mọi `AI_SWITCH_*` khi khởi động trước khi nạp `core.js`; đặt `AI_SWITCH_ALLOW_TEST_HOOKS=1` để dùng khi kiểm thử bản cài (smoke test làm vậy). Đây là bảo vệ chống dùng nhầm, không phải ranh giới bảo mật.
- **Một cửa sổ** (`requestSingleInstanceLock`): mở lần hai chỉ đưa cửa sổ đang có lên trước (cũng tránh hai tiến trình tranh thư mục dữ liệu). Tắt khi chạy chế độ chụp ảnh kiểm thử.
- **Phím tắt:** Ctrl+N thêm tài khoản, Ctrl+F (hoặc Ctrl+K) tìm; không hoạt động khi đang mở hộp thoại.
- **Smoke test bản đóng gói** (`npm run smoke`, `scripts/smoke.js`): mở file thực thi trong `dist/` với dữ liệu giả, chụp cửa sổ, đọc lại tiêu đề/số dòng/tên tài khoản, kiểm tra nhật ký được ghi và không chứa token. Thêm vào quy trình Codemagic sau bước đóng gói.
- **Phát hành:** `docs/RELEASE.md`; `CHANGELOG.md` bắt buộc có mục cho mỗi phiên bản; `npm run release:check` kiểm tra thẻ `ai-switch-vX.Y.Z` khớp `package.json`.
- **Tài liệu người dùng:** `docs/GUIDE.md`.

## Tính năng cho nhóm (lớp thêm sau 0.2.0)
- `core.js`: siêu dữ liệu riêng ở `<profile>/.meta.json` (nhãn, ghi chú, ghim, thư mục, dùng lần cuối); thùng rác có hạn `<store>/.deleted-<ms>-<tên>` giữ 30 phút (`trashList/trashRestore`, dọn khi liệt kê và khi khởi động). Xoá và dọn trùng đều đi qua `removeProfileDir` nên đều hoàn tác được.
- `policy.js`: quy tắc công ty đọc từ `%ProgramData%\AI Switch\policy.json` (macOS `/Library/Application Support/AI Switch/policy.json`, hoặc biến `AI_SWITCH_POLICY` khi thử). Khoá: `disableProviders` (không được tắt cả ba), `disableHealthCheck`, `lockLanguage`, `disableUpdateCheck`, `disableIssueButton`, `disableRemoteLogin`. File sai bị bỏ qua và ghi nhật ký. **Đây không phải ranh giới bảo mật**: người dùng có quyền ghi thư mục ứng dụng vẫn né được; chỉ là mặc định quản trị.
- `update.js`: báo bản mới qua API phát hành công khai (chỉ khi người dùng bật); liên kết mở ra bị giới hạn trong repo này. Không tự cài.
- **Mức đã dùng** (`.usage.json` trong từng profile: `{ source, windows: [{ key, pct, resetsAt, at }] }`, không có dữ liệu nhạy cảm). Ba nguồn: sự kiện `rate_limit_event` của lần kiểm tra "hi" (`health.js` `claudeUsage`); `rate_limits` mà Claude Code truyền cho status line (`liveRecord`); dòng `rate_limits` trong file phiên của Codex (`pullCodexUsage`). Khung quá giờ reset thành 0% (`reset: true`), quá 7 ngày thì bỏ. Mỗi khung có `hist` ngắn (6 giờ, tối đa 80 điểm) cho `forecast` trong `health.js`; `useFirst` là limit tuần reset trong 24 giờ mà còn trên 10%. Tự mở cùng máy tính: `rust/core/src/autostart.rs` (khoá Run của người dùng trên Windows, LaunchAgent trên macOS). `.limits` có cột thứ ba là giờ reset thật. Lõi Rust: `rust/core/src/usage.rs`.
- **Theo dõi trực tiếp**: `liveInstall` đổi lệnh status line thành `{ <exe> statusline --tee || cat; } | ( <lệnh cũ> )`; `liveUninstall` lấy lại đúng lệnh cũ. `<store>/.live.json` ghim mỗi phiên với tài khoản ở lần gọi đầu để không gán nhầm sau khi chuyển. Định dạng `rate_limits`/`rate_limit_event` xác nhận bằng cách chạy thật Claude Code 2.1.358, chưa đối chiếu tài liệu chính thức; đổi định dạng thì chỉ mất số liệu, phần khác vẫn chạy.
- **Bảng ở khay** (chỉ bản Tauri): `renderer/tray.html` + `tray.js`, cửa sổ `tray` tạo khi bấm và huỷ khi mất tiêu điểm; kênh `quick` đọc file mỗi 3 giây khi đang mở.
- `watch.js`: nhắc hết hạn (`dueReminders`) và phát hiện hook cũ của công cụ khác trong `settings.json` (`detectCswitchHook`, chỉ để cảnh báo). `main.js` giữ khay hệ thống, thông báo, cài đặt ứng dụng (`settings.json` trong userData: updateCheck, tray, notify, lang) và nút báo lỗi.
- `scripts/check-cli-flags.js` + quy trình Codemagic `ai-switch-cli-compat` (đặt lịch trong giao diện Codemagic): kiểm tra các tuỳ chọn `claude` mà health check và đăng nhập dùng.
- Cố ý **chưa làm:** hiển thị mức dùng/hạn mức theo tài khoản (cần sửa status line của người dùng, chỉ cập nhật khi tài khoản đó được dùng), hiển thị thanh toán (không có nguồn an toàn), tự cập nhật (cần ký số), tài khoản mặc định theo thư mục tự động (cần tích hợp shell), kiểm thử Playwright cho Electron, hướng dẫn lần đầu.

## Dòng lệnh aisw và token xoay trong side/
- `bin/aisw.js`: CLI mỏng trên `core.js` (không phụ thuộc thêm gói nào, `util.parseArgs`). Đầu ra `--json` cho script; mã thoát khai báo ở đầu file. Ghi đè CLI bằng `AI_SWITCH_<CLAUDE|CODEX|GEMINI>_BIN` và `_BASEARGS` (cũng dùng cho test). Trên Windows nếu CLI là `.cmd` thì chỉ nhận đối số đơn giản (tránh chèn lệnh qua cmd.exe); bản native không bị hạn chế.
- `core.syncFromSide`: chép `<profile>/side/.credentials.json` (Codex: `auth.json`) về profile khi file ở side **mới hơn, đọc được, còn refresh token và khác nội dung**; gọi trong `list`, `use`, `side`, `healthCheck` và sau `aisw run`. Lý do: CLI tự xoay token trong thư mục riêng, bản lưu ở profile sẽ thành token cũ nếu không chép ngược.
- Hướng đi (từ nghiên cứu thị trường, nguồn thứ cấp): chế độ chính nên là "mỗi tài khoản một thư mục cấu hình" (`aisw run`) vì không phụ thuộc cách CLI lưu token từng hệ điều hành; `use` (hoán đổi file) mong manh ở macOS (Keychain), Codex/Gemini có thể dùng kho khoá. Chưa kiểm chứng trên macOS.
- Chưa làm: gói phân phối riêng cho CLI (npm/cargo-dist), ký số, tự cập nhật, chuyển lõi sang Rust/Go, hỗ trợ Keychain. Điều khoản của Anthropic/OpenAI/Google về dùng lại token OAuth **chưa được đọc nguyên văn** (xem báo cáo nghiên cứu trong lịch sử trao đổi); cần người đọc trước khi phát hành rộng.

## Đăng nhập từ xa và biểu tượng thương hiệu
- `remote-login.js`: chạy `claude auth login` ẩn trong thư mục tạm của lần đăng nhập, lấy liên kết (chỉ nhận https của claude.ai, claude.com, anthropic.com), nhận mã qua stdin ("Paste code here if prompted"). Liên kết và mã **không bao giờ ghi nhật ký**; môi trường CLI được làm sạch trước khi đặt `CLAUDE_CONFIG_DIR`; phiên tự dọn sau 10 phút hoặc khi CLI thoát; thoát ứng dụng thì dừng mọi phiên. Cách hoạt động của lời nhắc dán mã chỉ đã được thử đến bước CLI in lời nhắc; **chưa từng hoàn tất đăng nhập thật bằng mã** (test dùng CLI giả `test/fake-claude-remote.js`).
- Đây là nhận quyền truy cập tài khoản của người khác theo cách có chủ đích: giao diện nêu rõ cảnh báo và email trước khi lưu. Đừng bỏ bước xác nhận.
- **Biểu tượng thương hiệu** (`renderer/icons.js`, `BRAND`): Claude và Gemini lấy từ Simple Icons (CC0), Codex (OpenAI) từ Lobe Icons (MIT; Simple Icons đã gỡ logo OpenAI). Nhãn hiệu thuộc chủ sở hữu; chỉ dùng để nhận diện công cụ được điều khiển, ứng dụng **không liên kết hay được bảo trợ** bởi Anthropic, OpenAI hay Google. Nếu chủ nhãn hiệu yêu cầu, thay bằng biểu tượng trung tính (đường vẽ cũ nằm trong lịch sử git).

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

- **Kiểm thử giao diện từng nút:** `npm run e2e` (cần bản đóng gói trong `dist/` hoặc electron đã cài; hoặc `--exe`/`--app`). Chạy 10 kịch bản (main, addnew, reloginOk, reloginWrong, remote, chrome, unsaved, providers, native, update; 120 bước) trên dữ liệu giả; không đụng tài khoản thật. Mọi lỗi giao diện từng gặp nên được thêm một bước vào `test/e2e/flows.js` (ví dụ lỗi đổi tên không làm mới danh sách). Hộp chọn file/thư mục/lưu của hệ điều hành và việc mở trình duyệt được thay bằng móc `AI_SWITCH_TEST_DIALOGS`, `AI_SWITCH_TEST_OPENED`, `AI_SWITCH_TEST_RELEASES` (xem `main.js`, bị gỡ khỏi bản đóng gói trừ khi `AI_SWITCH_ALLOW_TEST_HOOKS=1`). Chưa tự động hoá được: hộp thoại thật của hệ điều hành, mở trình duyệt/terminal thật, khay hệ thống, thông báo hệ điều hành.

```
cd tools/ai-switch
npm install          # lần đầu; nếu thiếu file chạy Electron: node node_modules/electron/install.js
npm start            # chạy ứng dụng
npm test             # toàn bộ test, dùng thư mục tạm và dữ liệu giả
npm run smoke        # tự kiểm tra bản đã đóng gói (cần dựng trước)
npm run release:check # kiểm tra phiên bản, thẻ và CHANGELOG trước khi phát hành
npm run icons        # sinh lại icon.png/icon.ico từ assets/icon.svg
npm run dist:win     # Windows: dist/AI-Switch-Setup-<version>.exe (NSIS)
npm run dist:mac     # macOS: dist/AI-Switch-<version>-universal.dmg và .zip (CHỈ chạy được trên macOS)
```

- **Mỗi hệ điều hành phải tự đóng gói trên chính nó** (macOS không build được trên Windows). Hiện CI GitHub-hosted của tổ chức không chạy được (hết quota), nên đóng gói thủ công trên máy Windows và máy Mac.
- **Chưa ký số** cả hai bản: Windows hiện SmartScreen ("Windows đã bảo vệ PC của bạn" → Thông tin thêm → Vẫn chạy); macOS Gatekeeper chặn ("không thể xác minh nhà phát triển"): mở app một lần (sẽ bị chặn), vào System Settings → Privacy & Security, kéo xuống bấm **Open Anyway** rồi xác nhận (macOS 15 trở lên không còn cách chuột phải → Mở); hoặc chạy `xattr -dr com.apple.quarantine "/Applications/AI Switch.app"` trong Terminal. Muốn hết cảnh báo cần chứng chỉ ký (Windows code signing, Apple Developer ID + notarize), chưa có.
- Kiểm thử giao diện bằng ảnh chụp (chỉ dùng khi phát triển): `AI_SWITCH_HOME=<thư mục giả>` đổi thư mục người dùng (và `userData`), `AI_SWITCH_SHOT=<file.png>` chụp rồi thoát, `AI_SWITCH_THEME=dark|light`, `AI_SWITCH_W/H`, `AI_SWITCH_EVAL=<js>`, `AI_SWITCH_NO_TERMINAL=1`, `AI_SWITCH_CLAUDE_BIN` + `AI_SWITCH_CLAUDE_BASEARGS` (JSON, ví dụ `["đường dẫn/fake-claude.js"]`; trỏ health check vào Claude giả, ví dụ `node` + `test/fake-claude.js`), `AI_SWITCH_FAKE_LOGIN=<email>` (chỉ có tác dụng khi có `AI_SWITCH_HOME`). **Không đổi `USERPROFILE`**: Chromium crash.

## 6. Mở rộng

- **Thêm ngôn ngữ:** thêm một khoá vào `DICT` trong `renderer/i18n.js` (đủ mọi khoá) và nút ở `renderPrefs()`. Test `i18n.test.js` bắt thiếu khoá/tham số/mã lỗi.
- **Thêm nhà cung cấp:** thêm vào `providers` trong `core.js` (`files`, `required`, `account()`, `sideEnv`), thêm nhãn bước đăng nhập `login.steps.<id>.1/2` và icon.
- **Thêm tool khác:** tạo `tools/<tên>/` là một ứng dụng riêng. Dùng chung chữ X (xem `assets/icon.svg`, nguồn `onex-erp/public/Logo Xb_App Icon.svg`, bỏ chữ "b" của Xbots) và đổi huy hiệu theo tool.
- **Mỗi lỗi mới:** dùng `fail('maLoi', 'tiếng Việt', {tham số})` và thêm `err.maLoi` cho cả hai ngôn ngữ.

## 7. Giới hạn đã biết và việc chưa làm

- **Chưa thử với CLI thật** sau khi khôi phục token (Claude Code, Codex, Gemini). Hãy thử trên tài khoản phụ (mục 8).
- **Chỉ hỗ trợ đăng nhập bằng tài khoản (OAuth/gói).** Khoá API (Anthropic, OpenAI, Gemini), Bedrock, Vertex AI chưa hỗ trợ: cần lưu khoá an toàn (Electron `safeStorage`) và áp dụng bằng biến môi trường lúc mở, không đặt cố định cho cả máy. Chưa làm.
- **Codex** chỉ hoạt động khi CLI lưu đăng nhập dạng file (không dùng keyring của hệ điều hành).
- **macOS:** bản macOS vẫn dựng bằng Electron cho đến khi bản Tauri được kiểm chứng trên Mac. Claude Code lưu token trong Keychain nên ứng dụng dùng chế độ thư mục riêng (`core.providers.claude.managed`; xem `docs/MAC-CHECKLIST.md`), `use/save/sync` không dùng cho Claude; Codex/Gemini và đồng bộ giao diện dùng file nên chạy được về nguyên tắc nhưng **chưa test trên Mac**. Cũng chưa build thử `dist:mac`.
- Chưa có Linux, chưa có tự cập nhật, chưa ký số, chưa test bằng trình đọc màn hình.
- Ngôn ngữ mặc định theo ngôn ngữ hệ thống (`vi*` → tiếng Việt, còn lại tiếng Anh).

## 8. Checklist kiểm thử thủ công trên máy thật (cần 2 tài khoản Claude)

0a. **Health check thật:** trên một tài khoản ít quan trọng, menu ⋯ → "Kiểm tra đăng nhập" phải ra "dùng được"; kiểm tra file đăng nhập của profile vẫn mở được bằng `claude` (token xoay đã được chép ngược). Ghi lại nếu thông báo lỗi thật của một tài khoản bị từ chối không được nhận là "từ chối".
0b. **Đăng nhập một lần bấm:** "Thêm tài khoản mới" → trình duyệt mở, terminal tự đóng sau khi đăng nhập, ứng dụng tự lưu. Nếu không nhận ra, ghi lại `.claude.json` trong thư mục tạm có `oauthAccount` hay không.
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
