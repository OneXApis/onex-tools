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
3. **Đóng hẳn ứng dụng terminal rồi mở lại** (VS Code, Windows Terminal, IDE...), kiểm tra: `cswitch current`.
   Chỉ mở tab mới là chưa đủ: tab mới kế thừa PATH cũ của ứng dụng đang chạy. Muốn dùng ngay trong cửa sổ hiện tại:
   ```powershell
   $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
   ```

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

## Dùng hằng ngày: lệnh `cc` (chuyển và mở Claude trong một bước)

```bash
cc              # hiện menu chọn tài khoản, rồi mở claude
cc b            # chuyển sang profile b rồi mở claude
cc b --resume   # tham số phía sau tên được chuyển cho claude
cc -            # giữ tài khoản hiện tại, mở claude
cc --resume     # tham số bắt đầu bằng "-": không đổi tài khoản
```

Nếu còn phiên `claude` khác đang chạy, `cc` hỏi xác nhận trước khi đổi (mặc định là **không đổi**).
Cài `cc` cùng lúc với `cswitch`: cùng thư mục, cùng PATH (macOS/Linux cần thêm `ln -sf .../cc ~/.local/bin/cc` và `chmod +x`).

Sau khi mở, kiểm tra email hiển thị đúng tài khoản.

## Chạy hai tài khoản cùng lúc: `cc -s`

`cc <tên>` đổi **tài khoản chính** (một file token dùng chung), nên các phiên `claude` đang chạy không đổi theo và có thể ghi đè token khi làm mới.
Khi cần chạy tài khoản khác **song song** với phiên đang mở, dùng chế độ tách biệt:

```bash
cc -s b             # mở claude bằng tài khoản b ở thư mục config riêng, không đụng tài khoản chính
cc -s               # chọn từ menu
cc -s b --resume    # tham số phía sau tên được chuyển cho claude
```

- Mỗi profile có thư mục config riêng ở `~/.claude-profiles/<tên>/side/` (token, `.claude.json`, và bản sao `settings.json` của bạn lúc tạo).
  Lịch sử chat và memory của chế độ này **tách riêng** với tài khoản chính.
- Token được `sync` ngược vào profile sau khi thoát (và qua hook nếu `settings.json` có hook, vì bản sao dùng cùng hook).
  Nếu profile được cập nhật ở chỗ khác mới hơn bản trong `side/`, lần chạy sau sẽ lấy bản mới.
- Nếu `<tên>` cũng đang là tài khoản chính, `cc -s` hỏi xác nhận (mặc định không chạy): cùng một tài khoản ở hai nơi có thể làm refresh token xoay lệch nhau.
- **macOS chưa hỗ trợ `cc -s`:** Claude Code lưu token trong Keychain theo từng thư mục config và tool chưa xử lý được. Linux và Windows dùng được.
  Khi có `CLAUDE_CONFIG_DIR`, bản macOS không đụng tới Keychain của tài khoản chính.
- Chưa kiểm chứng với login thật: giả định Claude Code ghi `.credentials.json` và `.claude.json` vào `CLAUDE_CONFIG_DIR` trên Windows/Linux.

## Tự động lưu token (khuyên dùng): hook `cswitch sync`

`cswitch sync` làm ba việc, không cần gõ `save`:
- Khớp một profile đã có: cập nhật token mới nhất cho profile đó.
- Tài khoản mới chưa có profile: tự tạo profile, tên lấy từ phần trước `@` của email (trùng thì thêm `-2`, `-3`...). Đổi tên bằng `cswitch rename`.
- Đang logout hoặc thiếu token: không làm gì, **không bao giờ ghi đè profile bằng dữ liệu rỗng**.

Gắn vào hook của Claude Code để mỗi lần mở và đóng phiên đều tự lưu. Thêm vào `~/.claude/settings.json`
(gộp vào khối `hooks` nếu đã có). Dùng `sync quiet` để hook không in gì.

Windows:
```json
{
  "hooks": {
    "SessionStart": [{ "hooks": [{ "type": "command", "command": "cswitch sync quiet" }] }],
    "SessionEnd":   [{ "hooks": [{ "type": "command", "command": "cswitch sync quiet" }] }]
  }
}
```
macOS/Linux: dùng cùng nội dung, `cswitch` phải nằm trong PATH mà Claude Code thấy.

Hook không thay được `use`: muốn đổi tài khoản vẫn phải đóng phiên và mở lại bằng `cc <tên>`.

**Chỗ hở của hook:** nếu Claude bị tắt đột ngột (kill terminal, treo máy) thì `SessionEnd` không chạy, và token đã làm mới giữa phiên
không kịp lưu. Vì vậy `cc` còn tự chạy `sync` ngay khi `claude` thoát (kể cả Ctrl+C, kể cả khi claude trả mã lỗi; mã thoát được giữ nguyên).
Hãy mở Claude bằng `cc` thay vì `claude` để được phủ thêm lớp này.

## Tự chuyển tài khoản khi hết limit (failover)

Phiên đang chạy giữ token trong bộ nhớ nên **không thể đổi tài khoản giữa chừng**. Thay vào đó `cc` làm người giám sát:

1. Thêm hook `StopFailure` (chạy khi một lượt kết thúc vì lỗi API, trong đó có `rate_limit`):
   ```json
   "StopFailure": [{ "hooks": [{ "type": "command",
     "command": "powershell.exe -NoProfile -ExecutionPolicy Bypass -File <đường dẫn>/cswitch.ps1 flag", "timeout": 10 }] }]
   ```
   (macOS/Linux: `<đường dẫn>/cswitch flag`.) Hook chỉ ghi một file cờ khi `cc` đang giám sát (biến `CSWITCH_FLAG`); không có `cc` thì không làm gì.
2. Thấy cờ, `cc` đợi 3 giây (để bạn đọc lỗi), tắt claude, chạy `cswitch use` sang profile kế tiếp chưa thử, rồi mở lại với `--continue`
   để nối đúng cuộc trò chuyện gần nhất. Tới tài khoản cuối cùng mà vẫn hết limit thì dừng và báo.

Giới hạn cần biết:
- Chỉ áp dụng cho phiên mở bằng `cc` (hoặc `ca`/`cb`...). Không áp dụng cho `cc -s` (thư mục tách biệt có lịch sử riêng, `--continue` không nối được).
- Docs chưa nói rõ hết quota theo gói có báo là `rate_limit` hay không; chưa kiểm chứng với limit thật.
- Lệnh đang chạy dở khi hết limit bị cắt; sau khi nối lại hãy nhắc claude làm tiếp.
- Đây là đổi tài khoản chính, nên các phiên claude khác đang chạy có thể ghi đè token (xem phần cảnh báo).

## Token bị thu hồi / profile cũ

Tool **không tự xoá** profile khi nghi token bị thu hồi. Biết chắc token còn sống hay không thì phải gọi server để làm mới token,
việc đó có thể xoay refresh token và làm hỏng chính profile đang kiểm tra; còn xoá thì không hoàn tác được.

- **Tự hồi phục:** profile được khớp theo `accountUuid`, không theo token. Nếu `cc <tên>` mà `claude` đòi login,
  cứ login lại đúng tài khoản đó. Lần `sync` kế tiếp (hook hoặc `cc` sau khi thoát) ghi token mới vào đúng profile cũ.
- **Xem profile nào đã cũ:** `cswitch list` có cột "Synced" (lần lưu cuối).
- **Dọn thủ công:** `cswitch prune [số ngày]` (mặc định 30) liệt kê profile quá N ngày chưa sync và **hỏi từng cái** (mặc định là không xoá).
  Profile đang active không bao giờ bị liệt kê.

## Các lệnh `cswitch`

```bash
cswitch save <tên>          # lưu tài khoản đang login thành profile
cswitch use <tên>           # chuyển sang profile (thoát Claude trước)
cswitch sync [quiet]        # tự lưu (xem phần trên)
cswitch rename <cũ> <mới>   # đổi tên profile
cswitch prune [số ngày]     # liệt kê profile lâu chưa sync, hỏi từng cái trước khi xoá
cswitch list                # danh sách profile, dấu * là tài khoản đang dùng, kèm lần lưu cuối
cswitch current             # đang login email nào, thuộc profile nào
cswitch remove <tên>        # xoá profile
cswitch doctor              # (macOS/Linux) kiểm tra môi trường
```

## Lưu ý quan trọng

- **Thoát hết phiên Claude Code trước khi `use`.** Phiên đang chạy giữ token cũ trong bộ nhớ và có thể ghi đè lại.
  Tool sẽ cảnh báo nếu thấy tiến trình `claude` đang chạy.
- **Đừng `/logout` để "đổi tài khoản" khi đã có profile.** Cứ `cc <tên>` (hoặc `cswitch use`). Claude Code không tự hỏi profile sau khi logout. `/logout` chỉ cần khi login một tài khoản **mới** lần đầu.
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
