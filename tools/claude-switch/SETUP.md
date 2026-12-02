# SETUP.md: hướng dẫn cài claude-switch dành cho Claude

> Người dùng nói "cài claude-switch" (hoặc tương tự) trong repo này: làm theo file này. Làm từng bước, báo kết quả từng bước,
> hỏi người dùng ở những chỗ ghi **HỎI**. Mọi bước đều chạy lại được nhiều lần (idempotent). Giải thích đầy đủ ở `README.md`.

## Quy tắc an toàn (bắt buộc)
- **Không bao giờ đọc, in, dán, commit hay gửi nội dung token**: `~/.claude/.credentials.json`, `~/.claude-profiles/**`, mục Keychain `Claude Code-credentials`.
  Chỉ dùng lệnh `cswitch list`, `cswitch current`, `cswitch doctor` (không chứa token) để kiểm tra.
- Chỉ dùng cho **tài khoản của chính người dùng, trên máy của họ**. Không copy profile giữa máy hoặc giữa người. Đã thử: token chép sang máy khác làm cả hai máy bị đòi đăng nhập lại; mỗi máy phải tự /login.
- Không tự `/logout`, không xoá `~/.claude/.credentials.json`, không `cswitch remove`/`prune` khi chưa được yêu cầu.
- Không sửa `~/.claude/settings.json` ngoài việc thêm hook ở Bước 4, và **sao lưu trước** (`settings.json.bak`). Giữ nguyên mọi hook có sẵn.
- Việc đăng nhập (`/login`) là thao tác trên trình duyệt của người dùng. Claude không làm thay được; hướng dẫn họ.

## Bước 0: kiểm tra môi trường
- Hệ điều hành: Windows (PowerShell) hay macOS/Linux (bash)?
- Windows: có `claude` trong PATH (`Get-Command claude`)? macOS/Linux: có `python3`, `node`, `claude`? Thiếu thì báo người dùng cách cài, đừng bỏ qua.
- Đường dẫn thư mục này = `<TOOL>` (thư mục chứa file SETUP.md).

## Bước 1: cài lệnh vào PATH
- Windows: `powershell -ExecutionPolicy Bypass -File "<TOOL>\install.ps1"`
- macOS/Linux: `bash "<TOOL>/install.sh"`

Script chỉ thêm PATH (Windows) hoặc symlink `cswitch`, `cc` vào `~/.local/bin` (macOS/Linux). Chạy lại không sao.
Sau đó **người dùng phải đóng hẳn ứng dụng terminal rồi mở lại** (tab mới chưa đủ). Trong phiên hiện tại, dùng đường dẫn đầy đủ hoặc nạp lại PATH:
- Windows: `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')`
- Kiểm tra: `cswitch current` (macOS/Linux: `cswitch doctor`, dòng "Nơi lưu token" là `keychain` trên macOS và `file` trên Linux).

## Bước 2: lưu từng tài khoản (mỗi tài khoản đăng nhập đúng một lần)
1. Chạy `cswitch current`. Nếu đang đăng nhập một tài khoản mà chưa có profile: **HỎI** người dùng đặt tên ngắn, rồi `cswitch save <tên>`.
2. Nếu người dùng có tài khoản thứ hai: hướng dẫn họ tự gõ `/login` trong Claude Code (hoặc chạy `claude` rồi `/login`) với tài khoản kia, thoát, rồi `cswitch save <tên2>`.
   (Không dùng `/logout`.)
3. `cswitch list` phải thấy đủ các tài khoản.

## Bước 3: kiểm tra khôi phục (rất nên làm một lần)
Bảo người dùng chạy trong terminal của họ (không phải trong phiên này): `cc <tên1>` rồi thoát, `cc <tên2>` rồi thoát.
Cả hai phải vào thẳng, không đòi đăng nhập. Nếu đòi: họ login lại rồi `cswitch save <tên>`; báo lại thông báo nếu vẫn lỗi.

## Bước 4: bật tự lưu token và failover khi hết limit
Có hai cách. Thử cách A trước.

**A. Plugin (khuyên dùng, không phải sửa `settings.json`).** Bảo người dùng gõ trong Claude Code:
```
/plugin marketplace add OneXApis/onex-tools
/plugin install cswitch@onex-tools
```
Yêu cầu: có `node`. Nếu lệnh lỗi, dùng cách B.

**B. Hook trong `~/.claude/settings.json`.** Đọc file; nếu đã có một hook chứa `cswitch` thì **dừng, không thêm lần nữa**.
Nếu chưa: sao lưu thành `settings.json.bak`, rồi **gộp** (không ghi đè) ba hook vào khối `hooks`:
`SessionStart` và `SessionEnd` chạy `sync quiet`, `StopFailure` chạy `flag`. Dùng đường dẫn đầy đủ tới `<TOOL>`.
- Windows: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <TOOL>/cswitch.ps1 sync quiet`, `"timeout": 10`, dùng dấu `/`. Hook `StopFailure` dùng `node <TOOL>/scripts/hook.mjs flag` (mọi hệ điều hành).
- macOS/Linux: `<TOOL>/cswitch sync quiet`. Hook `StopFailure`: `node <TOOL>/scripts/hook.mjs flag`.
Sau khi sửa: xác nhận file vẫn là JSON hợp lệ. **Không dùng cả A lẫn B** (hook sẽ chạy đôi).

## Bước 5: hướng dẫn dùng hằng ngày
Nói ngắn gọn cho người dùng:
- Mở Claude bằng **`cc`** thay vì `claude`: `cc` (menu), `cc <tên>` (đổi tài khoản rồi mở), `cc -s <tên>` (chạy song song, không đổi tài khoản chính), `cc -` (giữ tài khoản).
- Hết limit thì `cc` tự chuyển sang tài khoản kế tiếp và `--continue`; còn từ 2 tài khoản để chọn thì hỏi bạn. Tuỳ chọn: `CSWITCH_ORDER=c,a,b` (thứ tự ưu tiên), `CSWITCH_COOLDOWN_MIN=60` (bỏ qua tài khoản vừa hết limit). (Chưa kiểm chứng với limit thật.)
- Tuỳ chọn: lệnh tắt `ca`, `cb`... (xem mục "Lệnh tắt" trong README).
- Chỉ đổi tài khoản khi đã thoát các phiên claude khác, hoặc dùng `cc -s`.

## Báo cáo cuối
Liệt kê rõ: đã làm gì, đã **kiểm chứng** gì (đã chạy lệnh nào, kết quả), chưa kiểm chứng gì (ví dụ bước 3 người dùng chưa chạy, failover chưa thử với limit thật).
Không khẳng định "đã xong" nếu chưa chạy kiểm tra.
