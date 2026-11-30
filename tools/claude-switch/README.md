# claude-switch (`cswitch`)

Lưu phiên đăng nhập của nhiều tài khoản Claude Code và chuyển qua lại **không phải auth lại**.

| Hệ điều hành | File | Trạng thái |
|---|---|---|
| Windows (PowerShell 5.1+) | `cswitch.ps1` + `cswitch.cmd` | Đã test trên máy thật |
| macOS | `cswitch` (bash) | Đã test logic bằng dữ liệu giả; **chưa test với Keychain thật** (xem [Khi gặp lỗi](#khi-gặp-lỗi)) |
| Linux | `cswitch` (bash) | Đã test logic bằng dữ liệu giả |

## Cách hoạt động

Claude Code lưu login ở hai chỗ:

| | Token OAuth | Thông tin tài khoản |
|---|---|---|
| Windows / Linux | `~/.claude/.credentials.json` | khối `oauthAccount` trong `~/.claude.json` |
| macOS | **Keychain** (service `Claude Code-credentials`) | khối `oauthAccount` trong `~/.claude.json` |

`cswitch save` chép hai phần này vào `~/.claude-profiles/<tên>/`. `cswitch use` chép ngược lại.
Lịch sử chat, settings, memory, MCP... trong `~/.claude.json` và `~/.claude/` **vẫn dùng chung** giữa các tài khoản.

Trước mỗi lần `use`, tool ghi token mới nhất của tài khoản hiện tại ngược vào profile của nó,
vì refresh token có thể đã xoay. Nhờ vậy profile không bị cũ.

## Cài đặt

### Windows

1. Clone repo, ví dụ vào `C:\work\onex-tools`.
2. Thêm thư mục tool vào PATH của user (chạy trong PowerShell):
   ```powershell
   $d = "C:\work\onex-tools\tools\claude-switch"
   [Environment]::SetEnvironmentVariable('Path', ([Environment]::GetEnvironmentVariable('Path','User').TrimEnd(';') + ';' + $d), 'User')
   ```
3. **Mở terminal mới**, kiểm tra: `cswitch current`.

Nếu PowerShell chặn script, `cswitch.cmd` đã gọi kèm `-ExecutionPolicy Bypass` nên cứ dùng `cswitch` (không gọi trực tiếp `.ps1`).

### macOS

1. Cần `python3`. Kiểm tra bằng `python3 --version`. Nếu chưa có: `xcode-select --install`.
2. Clone repo, ví dụ vào `~/work/onex-tools`, rồi tạo lệnh:
   ```bash
   chmod +x ~/work/onex-tools/tools/claude-switch/cswitch
   mkdir -p ~/.local/bin
   ln -sf ~/work/onex-tools/tools/claude-switch/cswitch ~/.local/bin/cswitch
   echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc
   ```
3. Mở terminal mới, kiểm tra: `cswitch doctor` (dòng "Nơi lưu token" nên là `keychain`).

### Linux

Giống macOS (cần `python3`), thay `~/.zshrc` bằng `~/.bashrc` nếu dùng bash.

## Dùng lần đầu (mỗi tài khoản đăng nhập đúng một lần)

```bash
cswitch save a          # 1. lưu tài khoản ĐANG login thành profile "a"
claude                  # 2. gõ /logout, login tài khoản thứ hai, rồi thoát Claude
cswitch save b          # 3. lưu tài khoản thứ hai thành profile "b"
```

Nếu chưa login tài khoản nào, chạy `claude`, login, thoát, rồi `cswitch save <tên>`.

## Dùng hằng ngày

```bash
cswitch use a           # chuyển sang tài khoản a
cswitch use b           # chuyển sang tài khoản b
cswitch list            # danh sách profile, dấu * là tài khoản đang dùng
cswitch current         # đang login email nào, thuộc profile nào
cswitch remove <tên>    # xoá profile
cswitch doctor          # (macOS/Linux) kiểm tra môi trường
```

Quy trình đúng mỗi lần đổi tài khoản: **thoát Claude Code → `cswitch use <tên>` → mở `claude` lại**.
Sau khi mở, kiểm tra email hiển thị đúng tài khoản.

## Lưu ý quan trọng

- **Thoát hết phiên Claude Code trước khi `use`.** Phiên đang chạy giữ token cũ trong bộ nhớ và có thể ghi đè lại.
  Tool sẽ cảnh báo nếu thấy tiến trình `claude` đang chạy.
- **Đừng `/logout` để "đổi tài khoản" khi đã có profile.** Cứ `cswitch use`. `/logout` chỉ cần khi login một tài khoản **mới** lần đầu.
  Chưa rõ `/logout` có thu hồi token trên server không; nếu có thì profile của tài khoản đó hết hiệu lực và phải login lại rồi `save` lại.
- **Nếu token trong profile hết hạn** (lâu không dùng, đổi mật khẩu, bị thu hồi): `claude` sẽ đòi login. Login lại rồi `cswitch save <tên>` để cập nhật.
- `~/.claude-profiles/` **chứa token**. Không commit, không gửi qua chat/email, không đồng bộ lên cloud. Repo này đã `.gitignore` nó.
- Trước mỗi lần sửa `~/.claude.json`, tool lưu bản sao `~/.claude.json.cswitch.bak`.
- **Chỉ dùng để mỗi người tự chuyển giữa các tài khoản của chính mình.** Không dùng để nhiều người dùng chung một tài khoản (có thể vi phạm điều khoản của Anthropic).
- Tool dựa vào cách Claude Code lưu login (Anthropic không công bố). Nếu bản Claude Code mới đổi cách lưu, tool có thể hỏng.

## Khi gặp lỗi

| Hiện tượng | Cách xử lý |
|---|---|
| `cswitch` không được nhận | Chưa mở terminal mới sau khi sửa PATH, hoặc PATH sai. |
| `Cần python3` (macOS/Linux) | Cài python3 (macOS: `xcode-select --install`). |
| macOS hiện hộp thoại Keychain | Chọn **Always Allow** để `security` đọc/ghi mục `Claude Code-credentials`. |
| `claude` vẫn đòi login sau `use` | Chạy `cswitch doctor`. Nếu "Nơi lưu token" là `none`, tool không thấy token: login rồi `save` lại. Nếu dùng `CLAUDE_CONFIG_DIR`, cần đặt biến đó trước khi chạy `cswitch`. |
| macOS: tên service Keychain khác | Đặt `CSWITCH_KEYCHAIN_SERVICE` bằng tên đúng. Xem tên bằng Keychain Access, tìm "claude". |
| Email hiển thị sai tài khoản | Còn phiên Claude đang chạy ghi đè. Thoát hết, `cswitch use` lại. |
| Muốn quay về như chưa dùng tool | Xoá `~/.claude-profiles/` và bỏ thư mục tool khỏi PATH. Claude Code không bị ảnh hưởng. |

Khi báo lỗi trên macOS/Linux, gửi kèm kết quả của `cswitch doctor` (không chứa token).

## Biến môi trường (tuỳ chọn, bản macOS/Linux)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Thư mục config của Claude Code (nếu bạn đã đổi) |
| `CSWITCH_STORE` | `~/.claude-profiles` | Nơi lưu profile |
| `CSWITCH_KEYCHAIN_SERVICE` | `Claude Code-credentials` | Tên mục Keychain trên macOS |
