# Nhật ký thay đổi

## 0.8.1 (chưa phát hành)

**Mới**
- **Auto Switch cho Codex:** tự chuyển sang tài khoản dự phòng bạn chọn khi hết hạn mức. Có thể chuyển sớm khi còn 5%, quay lại tài khoản ban đầu sau khi reset và tiếp tục khi mở lại ứng dụng. Mất mạng hay chưa có dự phòng thì vẫn bật và tự thử lại. Khác workspace thì phải xác nhận được phép dùng chung nội dung.
- **Phiên CLI tự đổi tài khoản** cho Codex và Gemini: `aisw auto`, thử trước bằng `aisw auto-preview`. Gemini không có theo dõi nền vì điều khoản của Google.
- **Dự án:** lưu thư mục và tài khoản, bấm một lần là mở đúng trong phiên riêng. Có thể để app tự chọn tài khoản nên dùng; phần Nâng cao có model, OneX Standard, MCP và API riêng. Lệnh `aisw projects`, `aisw work`. Xem [hướng dẫn](docs/PROJECTS.md).
- **Hạn mức Codex** 5 giờ và 7 ngày đọc qua Codex App Server, kể cả tài khoản chưa mở phiên. `aisw desktop-status` cho biết Codex đang mở dùng email nào.
- Bản Windows và macOS mang theo `aisw`, nên mở phiên từ Dự án và Auto Switch không cần cài thêm gì. Bản AppImage vẫn cần cài `aisw` riêng.

**Sửa**
- Một thứ tự gợi ý duy nhất cho danh sách chính, khay, Dự án và Auto Switch.
- Mở được terminal khi ứng dụng nằm trong thư mục có dấu cách (như thư mục cài mặc định).
- Claude: hết limit riêng một model không khoá cả tài khoản khi kiểm tra; bỏ qua báo hết limit từ phiên đang gắn với tài khoản khác.
- Codex: không còn báo trùng khi nhiều thành viên cùng Team hoặc cùng email khác workspace. Claude phân biệt thêm theo tổ chức.
- macOS: tài khoản lưu từ bản cũ đăng nhập lại không còn bị báo nhầm là "tài khoản khác".

Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/); phiên bản theo [SemVer](https://semver.org/lang/vi/). Mỗi bản phát hành bắt buộc có một mục ở đây (`npm run release:check` kiểm tra).

## Chưa phát hành

## 0.7.4 - 2027-01-01

### Sửa
- **macOS: tự chuyển khi hết limit và các cảnh báo không chạy.** Hook nay được đưa vào thư mục riêng của từng tài khoản mỗi lần mở Claude từ ứng dụng hoặc `aisw claude`. Cảnh báo 90%, dự báo và gợi ý chuyển tính theo tài khoản có phiên vừa báo số trong 1 giờ.
- **Khoá nhầm tài khoản nhiều ngày:** khung 5 giờ đầy mà limit tuần ở mức 95% trở lên thì trước đây bị chờ tới lúc reset tuần. Nay chờ đúng khung đang đầy.
- **Dấu "Hết limit" tạm 60 phút** được kéo tới giờ reset thật ngay khi có số liệu.
- Failover và gợi ý chuyển không còn chọn bản lưu trùng của chính tài khoản vừa hết limit.
- Khung riêng của một model đầy thì không coi cả tài khoản là hết limit.
- **Nên dùng trước** không hiện khi khung 5 giờ đã dùng từ 80% hoặc số liệu cũ hơn 24 giờ.
- Mở lại phiên cũ bằng `--continue` hoặc `--resume` sau khi đổi tài khoản: mức đã dùng lại được cập nhật (cần gắn hook).
- Dòng lý do hiện chữ kỹ thuật `health.reason.loggedOut` khi tài khoản bị đăng xuất (macOS).

### Thay đổi
- **Bảng ở khay:** tài khoản nên chuyển sang nằm ngay dưới tài khoản đang dùng, tài khoản cần đăng nhập lại ở cuối; hết limit thì có nút chuyển ngay; nút Đăng nhập lại mở thẳng bước đăng nhập; ghi rõ Cập nhật gửi tin nhắn tới mấy tài khoản; bấm ra ngoài khi đang cập nhật thì lượt cập nhật vẫn chạy hết.
- **Dự báo** ghi giờ dạng "khoảng 23:00 hôm nay"; còn dưới một giờ thì ghi "trong chưa tới 1 giờ nữa"; đang hết limit thì không dự báo.
- Mục thông báo trong Cài đặt nói rõ gồm cả cảnh báo limit.

## 0.7.3 - 2026-12-31

### Thêm
- **Linux** (x64 và ARM64): bản cài `.deb` và `.AppImage`, lệnh `aisw` một file chạy trên mọi bản phân phối. Tự tìm terminal có sẵn, tự mở cùng máy, bảng mức đã dùng mở từ menu của khay.
- **Mac Intel:** bản macOS giờ là một file dùng chung cho cả chip Apple và Intel.

### Sửa
- **macOS báo chưa cài Claude dù đã cài:** ứng dụng mở từ Finder chỉ nhận PATH tối thiểu. Nay tự tìm thêm ở các nơi thường cài (`~/.local/bin`, Homebrew, npm, nvm, fnm, volta, bun, pnpm).

## 0.7.2 - 2026-12-31

### Thay đổi
- **Bản macOS được ký bằng Developer ID và notarize**: mở bình thường, không còn bị chặn lần đầu. Bản này là file `.zip` (mở ra, kéo AI Switch vào Applications). Chức năng giống 0.7.1.

## 0.7.1 - 2026-12-31

### Thêm
- **Dự báo lúc hết limit** theo nhịp dùng 6 giờ gần nhất (khung 5 giờ: 1 giờ), làm tròn tới giờ; đủ dùng thì nói đủ, ít số liệu thì không đoán. Thông báo sớm khi dự báo hết trước giờ reset (tuần: trong 6 giờ tới).
- **Tự mở cùng máy tính**, ẩn ở khay (Cài đặt, mặc định tắt).
- Nhãn **Nên dùng trước** cho tài khoản có limit tuần reset trong 24 giờ mà còn trên 10%; failover và gợi ý chuyển ưu tiên tài khoản này.
- Thông báo khi tài khoản từng hết limit dùng lại được.

### Sửa
- Tài khoản vừa qua giờ reset hiện 0% "đã reset" và được coi là còn nguyên hạn mức; trước đây hiện "chưa có số liệu" và bị tính như đã dùng 50%.

## 0.7.0 - 2026-12-31

### Thêm
- **Mức đã dùng từng tài khoản** (Claude, Codex): thanh % và giờ reset trong danh sách, cột "Đã dùng" trong `aisw list`, lệnh `aisw usage [--refresh]`.
- **Bảng thao tác nhanh ở khay** (bấm trái): mức đã dùng mọi tài khoản, chuyển tài khoản, cập nhật, mở ứng dụng. Rê chuột xem nhanh tài khoản đang dùng. Bấm phải vẫn là menu.
- **Theo dõi trực tiếp Claude Code** qua status line (`aisw live install`, hoặc nút Bật trong Cài đặt): cập nhật sau mỗi lượt trả lời, không tốn prompt, giữ nguyên status line đang có.
- Thông báo khi tài khoản đang dùng chạm 90%.

### Thay đổi
- Nhãn "Hết limit" giữ tới **giờ reset thật** khi biết (trước đây luôn 60 phút), nên failover không quay lại tài khoản còn hết limit tuần.
- Failover và gợi ý chuyển ưu tiên tài khoản **còn nhiều hạn mức nhất** (sau tài khoản đã ghim).

### Giới hạn
- Số Claude của tài khoản không đang chạy là của lần kiểm tra gần nhất. Gemini chưa có số liệu.

## 0.6.1 - 2026-12-31

### Sửa
- **Hook không chạy trên Windows:** Claude Code chạy lệnh hook qua bash nên dấu `\` trong đường dẫn bị nuốt (`C:\Users\x\aisw.exe` thành `C:Usersx…`, lỗi "command not found" ở `SessionStart`). `aisw hook install` và nút Gắn hook giờ ghi đường dẫn bằng dấu `/`. Ai đã gắn từ 0.6.0 cần chạy lại `aisw hook install`.
- **Hết hạn mức báo "chưa xác định":** thông báo kiểu "You've hit your weekly limit" không được nhận ra; nay kiểm tra thật báo "dùng được nhưng đang hết hạn mức". Kiểm tra thật cũng ghi nhớ tài khoản hết hạn mức (hiện nhãn "Hết limit", failover bỏ qua) và xoá dấu khi tài khoản dùng được lại.

## 0.6.0 - 2026-12-30

### Thêm
- **Tự chuyển khi hết limit (thay `cswitch`/`cc`)**: `aisw claude [tên]` chạy Claude Code có giám sát; khi hook báo `rate_limit` thì đợi 3 giây, tắt Claude, ghi nhớ tài khoản vừa hết limit (mặc định 60 phút, `AISW_COOLDOWN_MIN`), chuyển sang tài khoản kế tiếp và mở lại với `--continue`. Không còn lựa chọn thì dừng với mã 5.
- `aisw hook install|uninstall|status`: gắn/gỡ hook vào `settings.json` của Claude Code (tự lưu token khi mở/đóng phiên, báo hết limit); giữ nguyên hook khác, lưu `settings.json.aisw.bak`. Ứng dụng tự xử lý `hook sync|flag` không cần cửa sổ.
- `aisw limits [--clear [tên]]` và `aisw prune [--days N] [--yes]` (liệt kê profile lâu chưa đồng bộ, hỏi từng cái, xoá vào thùng rác 30 phút).
- **Giao diện:** nhãn "Hết limit" trên tài khoản, thanh gợi ý chuyển sang tài khoản kế tiếp, mục đánh dấu/bỏ đánh dấu hết limit trong menu, nút Gắn/Gỡ hook ở Cài đặt.
- Bản phát hành Windows kèm `aisw-<phiên bản>-x64.exe` (dòng lệnh Rust, một file, không cần Node).

### Giới hạn
- Failover mới kiểm chứng với `claude` giả; chưa kiểm chứng với limit theo gói thật của Anthropic. Hook không có `aisw claude` giám sát chỉ đánh dấu và gợi ý, không tự chuyển.
- Trên macOS (thư mục riêng từng tài khoản) `--continue` sau khi chuyển không nối được cuộc trò chuyện cũ. Chưa chạy trên Mac thật.

## 0.5.1 - 2026-12-30

### Sửa
- **Màu logo:** hai nhánh ngang của chữ X trước đây là cam 70% độ đục trên nền tối nên ra màu nâu vàng. Nay dùng đúng hai tông cam của logo OneX (`#ff910b` và `#ffb153`), ở cả biểu tượng ứng dụng, logo trong giao diện, khay hệ thống và bộ cài.

### Thêm
- Chuẩn bị bản **Tauri cho macOS** (thử nghiệm, chưa dựng trên Mac): bộ biểu tượng `.icns`, cấu hình dmg, `npm run tauri:build` dựng dmg trên macOS, quy trình Codemagic `ai-switch-tauri-mac-verify` (chạy tay), `smoke --tauri`, và phần "Bản Tauri trên macOS" trong `docs/MAC-CHECKLIST.md`. Lõi và CLI đã biên dịch thử cho `aarch64` và `x86_64-apple-darwin` từ Windows (qua); crate ứng dụng không kiểm tra chéo được nên cần Mac thật.

## 0.5.0 - 2026-12-30

### Thay đổi lớn
- **Bản Windows nay là bản Tauri 2 với lõi Rust** (`rust/`): bộ cài **2,3 MB** thay vì 113 MB, cài xong 6,3 MB thay vì 310 MB, cửa sổ hiện sau 0,2 giây thay vì khoảng 1–2 giây. RAM gần như không đổi (cùng engine Chromium của WebView2). Giao diện web dùng chung với bản Electron; toàn bộ 132 bước e2e (từng nút) đạt trên bản đã cài.
- Bản macOS vẫn dựng bằng Electron (`npm run dist:mac`) cho đến khi bản Tauri được kiểm chứng trên Mac.

### Thêm
- Lõi `aisw-core` và CLI `aisw` bằng Rust (`rust/core`, `rust/cli`): cùng kho profile, cùng chế độ thư mục riêng; qua cùng bộ test CLI của bản JS (`npm run rust:parity`). `aisw.exe` chỉ 1,5 MB và không cần Node.js.
- Vỏ Tauri (`rust/app`) có đủ chức năng của bản Electron: từng kênh IPC, khay hệ thống, nhắc hạn bằng thông báo, đăng nhập hộ, xuất/nhập giao diện, báo bản mới, chính sách công ty, chế độ kiểm thử. Lệnh dựng: `npm run tauri:build`; kiểm thử: `npm run e2e:tauri`, `npm run smoke:tauri`.
- Test `tauri.test.js`: mọi kênh của `preload.js` đều có nhánh xử lý ở phía Rust, cầu nối giao diện sinh từ `preload.js`, khoá quyền, khớp phiên bản.

## 0.4.0 - 2026-12-30

### Thêm
- Chế độ "thư mục cấu hình riêng" cho Claude Code, mặc định bật trên macOS (thử nghiệm, chưa kiểm chứng trên Mac thật): mỗi tài khoản là một thư mục `CLAUDE_CONFIG_DIR` do chính CLI đăng nhập và tự lưu token (Keychain); ứng dụng chỉ hỏi `claude auth status --json`, không đọc hay chép token. Nút "Mở … bằng tài khoản này" thay cho "Chuyển sang"; `aisw use/save/sync` báo rõ là không dùng cho Claude ở chế độ này. Có kiểm thử với CLI giả kiểu Keychain (11 test + kịch bản e2e `managed`).
- Danh sách kiểm tra cho người có máy Mac: `docs/MAC-CHECKLIST.md`.
- Quy trình Codemagic `ai-switch-mac-verify` (chạy tay, không phát hành): kiểm chứng trên Mac thật test, dựng dmg, smoke, e2e và hành vi của Claude Code. Test giữ cho `codemagic.yaml` luôn hợp lệ.

## 0.3.1 - 2026-12-29

### Thêm
- **Dòng lệnh `aisw`** (`bin/aisw.js`) dùng chung lõi và kho profile với ứng dụng: list, current, use, **run (thư mục cấu hình riêng, khuyên dùng)**, save, sync, login (trong terminal, hợp máy chủ không giao diện), rename, rm/trash/restore, health, doctor, completions cho bash/zsh/fish/powershell; `--json`, mã thoát chuẩn, không in token.

### Sửa
- `aisw` tìm đúng file chạy của CLI trên Windows (bỏ file không đuôi của npm, chạy `.cmd` qua cmd.exe); `aisw doctor` đọc được phiên bản Gemini.
- Token được CLI làm mới trong thư mục riêng của profile (`side/`, dùng khi mở song song hoặc `aisw run`) nay tự chép ngược về profile; trước đây bản lưu có thể thành token cũ và không dùng được nữa.

## 0.3.0 - 2026-12-29

### Thêm
- Móc kiểm thử (chỉ bật qua biến môi trường, bị gỡ khỏi bản đóng gói thông thường) cho hộp chọn file, hộp lưu file, việc mở liên kết và nguồn bản phát hành, để e2e chạy được các nút dùng hộp thoại của hệ điều hành.
- `npm run e2e` (`scripts/e2e.js`, `test/e2e/flows.js`): kiểm thử giao diện đi qua từng nút trong ứng dụng thật bằng dữ liệu giả và CLI giả (120 bước, 10 kịch bản: danh sách, đổi tên, nhãn/ghim, xoá/hoàn tác, dọn trùng, kiểm tra, đăng nhập mới/lại/hộ, Codex và Gemini, xuất/nhập giao diện, chẩn đoán, báo lỗi, báo bản mới, cài đặt, phím tắt).
- **Đăng nhập từ xa** (Claude Code): lấy liên kết đăng nhập để chủ tài khoản mở ở nơi khác rồi gửi lại mã; ứng dụng dán mã, hiện email và chỉ lưu sau khi người dùng xác nhận. Tắt được bằng `disableRemoteLogin` trong `policy.json`.
- **Biểu tượng thương hiệu thật** của Claude, Codex (OpenAI) và Gemini ở thanh bên và tiêu đề trang.
- **Responsive:** kiểm tra ở 10 kích thước từ 320 đến 2560 px; cửa sổ tối thiểu 320 px; thanh công cụ thành lưới ở màn hẹp, phần đầu cuộn cùng danh sách khi màn vừa hẹp vừa thấp; nút 44 px trên thiết bị cảm ứng.
- Đưa file cài lên GitHub Releases từ CI (`npm run release:publish`), kèm `SHA256SUMS.txt`; thêm quy trình dựng macOS trong Codemagic.
- README: hướng dẫn cài từ trang Releases, không cần clone hay build.
- **Nhãn, ghi chú, ghim** cho từng tài khoản; **thư mục làm việc mặc định** (mở công cụ dòng lệnh ở đó) và "Mở trong thư mục khác…"; cột "dùng lần cuối" và nút sắp xếp theo tên / gần đây.
- **Xoá có thể hoàn tác:** bản xoá (và bản trùng được dọn) được giữ 30 phút; nút "Hoàn tác" và mục "Khôi phục…". Trong thời gian đó token vẫn nằm trên đĩa trong thư mục ẩn `.deleted-*` của kho profile.
- **Khay hệ thống** (tuỳ chọn): đổi tài khoản bằng một lần bấm, đóng cửa sổ thì thu nhỏ vào khay.
- **Nhắc trước khi hết hạn** (thông báo hệ điều hành, tối đa một lần mỗi ngày cho mỗi tài khoản; tắt được).
- **Báo có bản mới** (tuỳ chọn, mặc định tắt): hỏi trang phát hành công khai, không gửi dữ liệu người dùng.
- **Cảnh báo xung đột với cswitch** khi `~/.claude/settings.json` có hook của cswitch.
- **Nút "Báo lỗi trên GitHub"**: chép báo cáo chẩn đoán đã che rồi mở trang tạo issue; người dùng tự dán.
- **Quy tắc công ty** (`policy.json`, tuỳ chọn): tắt Gemini/Codex, tắt kiểm tra thật, khoá ngôn ngữ, tắt báo bản mới, tắt nút báo lỗi.
- Quy trình Codemagic `ai-switch-cli-compat` + `scripts/check-cli-flags.js`: kiểm tra các tuỳ chọn của `claude` mà ứng dụng dựa vào.

### Sửa
- **Đổi tên profile:** sau khi đổi tên thành công, danh sách không làm mới nên dòng cũ vẫn hiện và lần đổi tên kế tiếp báo "Không có profile". Nay đổi tên trả về tên mới, mọi thao tác thành công đều làm mới danh sách, và thao tác trên dòng đã cũ (đổi tên/xoá từ bên ngoài) báo lỗi rõ rồi tự làm mới.
- Hộp thoại: đầu và chân cố định, chỉ phần thân cuộn (tiêu đề và nút luôn thấy, kể cả cửa sổ thấp).
- Hết cảnh báo Node DEP0190 khi đọc phiên bản CLI; ô nhập đủ 44 px ở cửa sổ hẹp; thanh công cụ không còn xuống hàng lộn xộn.
- File băm SHA256 tách theo hệ điều hành (`SHA256SUMS-windows.txt`, `SHA256SUMS-macos.txt`) để hai bản dựng không ghi đè nhau.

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
