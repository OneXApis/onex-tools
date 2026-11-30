# claude-switch (`cswitch`)

Lưu phiên đăng nhập của nhiều tài khoản Claude Code và chuyển qua lại mà không phải auth lại.
Chỉ chạy trên **Windows PowerShell 5.1+**.

## Cài đặt
Thêm thư mục này vào PATH (user), mở terminal mới:

```powershell
$d = "<đường dẫn tới tools\claude-switch>"
[Environment]::SetEnvironmentVariable('Path', ([Environment]::GetEnvironmentVariable('Path','User').TrimEnd(';') + ';' + $d), 'User')
```

## Dùng lần đầu (mỗi tài khoản login một lần)
```powershell
cswitch save a       # lưu tài khoản ĐANG login thành profile "a"
claude               # /logout, login tài khoản khác, rồi thoát
cswitch save b
```

## Hằng ngày
```powershell
cswitch use a        # chuyển sang a
cswitch use b
cswitch list         # dấu * là tài khoản đang dùng
cswitch current
cswitch remove <tên>
```

## Cách hoạt động
Claude Code lưu login ở `~\.claude\.credentials.json` (token OAuth) và khối `oauthAccount` trong `~\.claude.json`.
Tool lưu hai phần này vào `~\.claude-profiles\<tên>\` và hoán đổi khi switch.
Lịch sử, settings, memory vẫn dùng chung. Trước mỗi lần switch, token mới nhất của tài khoản hiện tại được ghi ngược vào profile của nó (refresh token có thể đã xoay).

## Lưu ý
- **Thoát hết phiên Claude Code trước khi switch.** Phiên đang chạy giữ token cũ trong bộ nhớ và có thể ghi đè lại.
- `~\.claude-profiles\` chứa token: không commit, không chia sẻ.
- Dựa vào cách Claude Code lưu login (không được Anthropic công bố). Bản Claude Code mới đổi cách lưu thì tool có thể hỏng.
- Chỉ dùng để **mỗi người tự chuyển giữa các tài khoản của chính mình**. Không dùng để nhiều người dùng chung một tài khoản (có thể vi phạm điều khoản của Anthropic).