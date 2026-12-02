# claude-switch (`cswitch` + `cc`)

Lưu phiên đăng nhập của nhiều tài khoản Claude Code và chuyển qua lại **không phải auth lại**.
Có thêm tự lưu token, chạy hai tài khoản song song, và tự chuyển sang tài khoản kế tiếp khi hết limit.

> Chỉ dành cho **các tài khoản của chính bạn, trên máy của bạn**. Xem [Chính sách và bảo mật](#chính-sách-và-bảo-mật).
> Đây là công cụ độc lập của OneXApis, **không phải sản phẩm của Anthropic**, không được Anthropic bảo hành hay hỗ trợ. Dùng theo giấy phép MIT, tự chịu trách nhiệm.
> Nếu bản Claude Code mới đổi cách lưu đăng nhập, tool có thể hỏng; mở issue trên GitHub nếu gặp.

## Bắt đầu nhanh (5 phút)

> **Cách nhanh nhất:** clone repo, mở Claude Code trong thư mục repo và nói "cài claude-switch". Claude đọc `SETUP.md` và làm từng bước hộ bạn.
> Hoặc tự cài bằng script: `install.ps1` (Windows) / `install.sh` (macOS, Linux), rồi bật hook bằng plugin: `/plugin marketplace add OneXApis/onex-tools` và `/plugin install cswitch@onex-tools`.

1. **Cài** (một lần): [Windows](#windows) / [macOS](#macos) / [Linux](#linux). Xong thì mở lại ứng dụng terminal và gõ `cswitch current` để kiểm tra.
2. **Lưu từng tài khoản** (mỗi tài khoản đăng nhập đúng một lần): xem [Dùng lần đầu](#dùng-lần-đầu-mỗi-tài-khoản-đăng-nhập-đúng-một-lần).
3. **Bật tự lưu và failover**: dán hook trong [Tự động lưu token](#tự-động-lưu-token-khuyên-dùng-hook-cswitch-sync) và [Tự chuyển khi hết limit](#tự-chuyển-tài-khoản-khi-hết-limit-failover).
4. **Dùng hằng ngày**: mở Claude bằng `cc` thay vì `claude`.

| Muốn | Gõ |
|---|---|
| Chọn tài khoản từ menu rồi mở claude | `cc` |
| Đổi sang tài khoản `b` rồi mở claude | `cc b` |
| Mở claude, giữ tài khoản hiện tại | `cc -` |
| Chạy `b` **song song** với phiên đang mở (không đổi tài khoản chính) | `cc -s b` |
| Xem các tài khoản đã lưu | `cswitch list` |
| Đang login tài khoản nào | `cswitch current` |

Mẹo đặt lệnh một chữ: xem [Lệnh tắt](#lệnh-tắt).

## Trạng thái kiểm chứng

| Hệ điều hành | File | Mức đã test |
|---|---|---|
| Windows (PowerShell 5.1+) | `cswitch.ps1` + `cswitch.cmd`, `cc.ps1` + `cc.cmd` | Đã test trên máy thật: lưu/chuyển profile, `cc -s` với `claude --version`, tự lưu bằng hook. |
| macOS | `cswitch`, `cc` (bash) | Mới test logic bằng dữ liệu giả; **chưa test với Keychain thật**. `cc -s` chưa hỗ trợ. |
| Linux | `cswitch`, `cc` (bash) | Mới test logic bằng dữ liệu giả (bản `cswitch` cần python3). |

**Chưa kiểm chứng với Claude Code thật** (hãy báo lại nếu bạn thử):
- `claude` vào thẳng không đòi login sau khi khôi phục token từ profile (test khôi phục).
- Claude ghi `.credentials.json` và `.claude.json` vào `CLAUDE_CONFIG_DIR` (cần cho `cc -s`) và token trong `side/` còn hiệu lực.
- Failover: hết quota theo gói có được hook `StopFailure` báo là `rate_limit` không, và `--continue` nối đúng cuộc trò chuyện.
- Token một tài khoản vẫn dùng được sau khi bạn đăng nhập tài khoản thứ hai (sau khi lưu cả hai, thử `cc a` rồi `cc b`).

## Cách hoạt động

Claude Code lưu login ở hai chỗ:

| | Token OAuth | Thông tin tài khoản |
|---|---|---|
| Windows / Linux | `~/.claude/.credentials.json` | khối `oauthAccount` trong `~/.claude.json` |
| macOS | **Keychain** (service `Claude Code-credentials`) | khối `oauthAccount` trong `~/.claude.json` |

`cswitch save` chép hai phần này vào `~/.claude-profiles/<tên>/`. `cswitch use` chép ngược lại.
Lịch sử chat, settings, memory, MCP... trong `~/.claude.json` và `~/.claude/` **vẫn dùng chung** giữa các tài khoản.
Profile được khớp theo `accountUuid` của tài khoản, không theo token.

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

Nếu PowerShell chặn script, `cswitch.cmd` và `cc.cmd` đã gọi kèm `-ExecutionPolicy Bypass` nên cứ dùng `cswitch` / `cc` (không gọi trực tiếp `.ps1`).

### macOS

1. Cần `python3`. Kiểm tra bằng `python3 --version`. Nếu chưa có: `xcode-select --install`.
2. Clone repo, ví dụ vào `~/work/onex-tools`, rồi tạo lệnh (cả `cswitch` và `cc`):
   ```bash
   chmod +x ~/work/onex-tools/tools/claude-switch/cswitch ~/work/onex-tools/tools/claude-switch/cc
   mkdir -p ~/.local/bin
   ln -sf ~/work/onex-tools/tools/claude-switch/cswitch ~/.local/bin/cswitch
   ln -sf ~/work/onex-tools/tools/claude-switch/cc ~/.local/bin/cc
   echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc
   ```
3. Mở terminal mới, kiểm tra: `cswitch doctor` (dòng "Nơi lưu token" nên là `keychain`).

### Linux

Giống macOS (cần `python3`), thay `~/.zshrc` bằng `~/.bashrc` nếu dùng bash.

## Dùng lần đầu (mỗi tài khoản đăng nhập đúng một lần)

```bash
cswitch save a          # 1. lưu tài khoản ĐANG login thành profile "a"
claude                  # 2. trong Claude gõ /login, đăng nhập tài khoản thứ hai, rồi thoát
cswitch save b          # 3. lưu tài khoản thứ hai thành profile "b"
cswitch list            # 4. phải thấy cả a và b
```

Nếu chưa login tài khoản nào, chạy `claude`, login, thoát, rồi `cswitch save <tên>`.
Nếu bạn đã bật hook tự lưu, bước `save` có thể đã được làm hộ (profile tự đặt tên theo phần trước `@` của email; đổi tên bằng `cswitch rename`).

Sau khi lưu xong cả hai, **kiểm tra một lần**: `cc a` rồi thoát, `cc b` rồi thoát. Cả hai phải vào thẳng, không đòi login.
Nếu một tài khoản bị đòi login thì login lại rồi `cswitch save <tên>` (xem [Token bị thu hồi](#token-bị-thu-hồi--profile-cũ)).

## Dùng hằng ngày: lệnh `cc` (chuyển và mở Claude trong một bước)

```bash
cc              # hiện menu chọn tài khoản, rồi mở claude
cc b            # chuyển sang profile b rồi mở claude
cc b --resume   # tham số phía sau tên được chuyển cho claude
cc -            # giữ tài khoản hiện tại, mở claude
cc --resume     # tham số bắt đầu bằng "-": không đổi tài khoản
```

Nếu còn phiên `claude` khác đang chạy, `cc` hỏi xác nhận trước khi đổi (mặc định là **không đổi**) và gợi ý dùng `cc -s`.
Sau khi mở, kiểm tra email hiển thị đúng tài khoản.

## Lệnh tắt

Cho đỡ gõ. Sửa tên cho khớp profile của bạn.

PowerShell (`notepad $PROFILE`, nếu chưa có thì `New-Item -Force $PROFILE`):
```powershell
function ca  { cc a @args }      # đổi sang a rồi mở claude
function cb  { cc b @args }
function cas { cc -s a @args }   # a chạy song song
function cbs { cc -s b @args }
```
bash/zsh (`~/.zshrc` hoặc `~/.bashrc`):
```bash
alias ca='cc a'; alias cb='cc b'; alias cas='cc -s a'; alias cbs='cc -s b'
```
Tên profile ngắn và có nghĩa thì dễ nhớ hơn: `cswitch rename a work`.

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

## Tự động lưu token (khuyên dùng): hook `cswitch sync`

`cswitch sync` làm ba việc, không cần gõ `save`:
- Khớp một profile đã có: cập nhật token mới nhất cho profile đó.
- Tài khoản mới chưa có profile: tự tạo profile, tên lấy từ phần trước `@` của email (trùng thì thêm `-2`, `-3`...). Đổi tên bằng `cswitch rename`.
- Đang logout hoặc thiếu token: không làm gì, **không bao giờ ghi đè profile bằng dữ liệu rỗng**.

Gắn vào hook của Claude Code để mỗi lần mở và đóng phiên đều tự lưu. Thêm vào `~/.claude/settings.json`
(gộp vào khối `hooks` nếu đã có). Dùng `sync quiet` để hook không in gì.

Windows (thay `<đường dẫn>` bằng thư mục tool, dùng dấu `/`):
```json
{
  "hooks": {
    "SessionStart": [{ "hooks": [{ "type": "command", "timeout": 10,
      "command": "powershell.exe -NoProfile -ExecutionPolicy Bypass -File <đường dẫn>/cswitch.ps1 sync quiet" }] }],
    "SessionEnd":   [{ "hooks": [{ "type": "command", "timeout": 10,
      "command": "powershell.exe -NoProfile -ExecutionPolicy Bypass -File <đường dẫn>/cswitch.ps1 sync quiet" }] }]
  }
}
```
macOS/Linux: `"command": "<đường dẫn>/cswitch sync quiet"` (dùng đường dẫn đầy đủ để không phụ thuộc PATH của Claude Code).

Hook không thay được `use`: muốn đổi tài khoản vẫn phải đóng phiên và mở lại bằng `cc <tên>`.

**Chỗ hở của hook:** nếu Claude bị tắt đột ngột (kill terminal, treo máy) thì `SessionEnd` không chạy, và token đã làm mới giữa phiên
không kịp lưu. Vì vậy `cc` còn tự chạy `sync` ngay khi `claude` thoát (kể cả Ctrl+C, kể cả khi claude trả mã lỗi; mã thoát được giữ nguyên).
Hãy mở Claude bằng `cc` thay vì `claude` để được phủ thêm lớp này.

## Tự chuyển tài khoản khi hết limit (failover)

Phiên đang chạy giữ token trong bộ nhớ nên **không thể đổi tài khoản giữa chừng**. Thay vào đó `cc` làm người giám sát:

1. Thêm hook `StopFailure` (chạy khi một lượt kết thúc vì lỗi API, trong đó có `rate_limit`), cùng khối `hooks` như trên:
   ```json
   "StopFailure": [{ "hooks": [{ "type": "command", "timeout": 10,
     "command": "node <đường dẫn>/scripts/hook.mjs flag" }] }]
   ```
   (Dùng `node` cho cả Windows, macOS, Linux: nhanh hơn PowerShell nên kịp ghi cờ trước khi claude thoát.) Hook chỉ ghi một file cờ khi `cc` đang giám sát (biến `CSWITCH_FLAG`); không có `cc` thì không làm gì và không in gì.
2. Thấy cờ, `cc` đợi 3 giây (để bạn đọc lỗi), tắt claude, ghi nhớ profile vừa hết limit, rồi chọn profile kế tiếp:
   - Bỏ qua profile đã thử trong lần chạy này và profile **vừa hết limit trong vòng `CSWITCH_COOLDOWN_MIN` phút** (mặc định 60; nhớ trong `~/.claude-profiles/.limits`, chỉ chứa tên và thời điểm).
   - Thứ tự: theo tên profile, hoặc theo `CSWITCH_ORDER=c,a,b` (các tên này đứng trước).
   - Còn đúng **một** lựa chọn thì tự chuyển. Còn **từ hai lựa chọn trở lên** và đang ở terminal thật thì hiện menu cho bạn chọn (Enter = lựa chọn đầu, `q` = thoát). Không có terminal tương tác thì tự chọn lựa chọn đầu.
   - Rồi `cswitch use` và mở lại với `--continue` để nối đúng cuộc trò chuyện gần nhất. Không còn lựa chọn nào thì dừng, báo tài khoản nào hết limit cách đây bao lâu.

Giới hạn cần biết:
- Chỉ áp dụng cho phiên mở bằng `cc` (hoặc `ca`/`cb`...). Không áp dụng cho `cc -s` (thư mục tách biệt có lịch sử riêng, `--continue` không nối được).
- Phiên mở bằng lệnh `claude` trực tiếp thì không có người giám sát, nên không tự chuyển.
- Đã kiểm chứng với `claude` thật: lỗi 429 `rate_limit_error` (giả lập bằng server cục bộ) làm hook `StopFailure` nhận `error: "rate_limit"`, và `cc` chuyển tài khoản đúng. **Chưa kiểm chứng** với limit theo gói thật của Anthropic (có thể mang giá trị `error` khác). Nếu không thấy tự chuyển, báo lại thông báo lỗi hiện trên màn hình.
- Menu chọn khi hết limit chưa test trong terminal thật (chỉ test đường tự chọn). Thời gian chờ là ước lượng cố định, không đọc giờ reset thật của Anthropic.
- Lỗi `rate_limit` tạm thời (429) cũng có thể kích hoạt chuyển tài khoản dù tài khoản đầu chưa hết quota.
- Lệnh đang chạy dở khi hết limit bị cắt; sau khi nối lại hãy nhắc claude làm tiếp.
- Đây là đổi tài khoản chính, nên các phiên claude khác đang chạy có thể ghi đè token (xem [Lưu ý quan trọng](#lưu-ý-quan-trọng)).
- Bản macOS/Linux chỉ tắt tiến trình chính của claude (Windows tắt cả cây tiến trình con).

## Token bị thu hồi / profile cũ

Tool **không tự xoá** profile khi nghi token bị thu hồi. Biết chắc token còn sống hay không thì phải gọi server để làm mới token,
việc đó có thể xoay refresh token và làm hỏng chính profile đang kiểm tra; còn xoá thì không hoàn tác được.

- **Tự hồi phục:** profile được khớp theo `accountUuid`, không theo token. Nếu `cc <tên>` mà `claude` đòi login,
  cứ login lại đúng tài khoản đó. Lần `sync` kế tiếp (hook hoặc `cc` sau khi thoát) ghi token mới vào đúng profile cũ.
- **Xem profile nào đã cũ:** `cswitch list` có cột "Synced" (lần lưu cuối).
- **Dọn thủ công:** `cswitch prune [số ngày]` (mặc định 30) liệt kê profile quá N ngày chưa sync và **hỏi từng cái** (mặc định là không xoá).
  Profile đang active không bao giờ bị liệt kê.

## Dùng trên nhiều máy

Profile nằm ở `~/.claude-profiles/` của **từng máy** và không được đồng bộ. Cách đúng:
- Cài tool trên máy mới, **đăng nhập từng tài khoản một lần trên máy đó** rồi `cswitch save <tên>`. Mỗi máy có token riêng, không đè nhau.
- **Không** copy `~/.claude-profiles/` hoặc token sang máy khác. **Đã thử thực tế: không dùng được.** Sau khi chép token của một tài khoản sang máy thứ hai thì máy gốc cũng bị đòi đăng nhập lại; phải đăng nhập lại mới dùng được.
  Lý do nhiều khả năng là token xoay vòng (máy nào làm mới trước thì bản của máy kia hết hiệu lực); chưa kiểm chứng xem Anthropic có gắn token với máy hay không. Tài liệu của Anthropic cũng không nói rõ việc này có được phép hay không.
  Một **tài khoản** vẫn đăng nhập được ở nhiều máy, miễn là mỗi máy tự đăng nhập để có token riêng.
- Tuyệt đối không đưa token cho người khác, không để repo, chat, email hay cloud sync giữ token.

## Các lệnh `cswitch`

```bash
cswitch save <tên>          # lưu tài khoản đang login thành profile
cswitch use <tên>           # chuyển sang profile (thoát Claude trước)
cswitch sync [quiet]        # tự lưu (xem phần trên)
cswitch flag                # (hook StopFailure) báo cho cc là hết limit; không dùng tay
cswitch side <tên>          # (cc -s dùng) chuẩn bị thư mục tách biệt, in đường dẫn
cswitch rename <cũ> <mới>   # đổi tên profile
cswitch prune [số ngày]     # liệt kê profile lâu chưa sync, hỏi từng cái trước khi xoá
cswitch list                # danh sách profile, dấu * là tài khoản đang dùng, kèm lần lưu cuối
cswitch current             # đang login email nào, thuộc profile nào
cswitch remove <tên>        # xoá profile (xoá luôn thư mục side)
cswitch doctor              # (macOS/Linux) kiểm tra môi trường
```

## Lưu ý quan trọng

- **Thoát hết phiên Claude Code trước khi `use`.** Phiên đang chạy giữ token cũ trong bộ nhớ và có thể ghi đè lại.
  Tool sẽ cảnh báo nếu thấy tiến trình `claude` đang chạy. Cần chạy song song thì dùng `cc -s`.
- **Đừng `/logout` để "đổi tài khoản" khi đã có profile.** Cứ `cc <tên>` (hoặc `cswitch use`). Claude Code không tự hỏi profile sau khi logout.
  Chưa rõ `/logout` có thu hồi token trên server không; nếu có thì profile của tài khoản đó hết hiệu lực và phải login lại rồi `save` lại.
- **Nếu token trong profile hết hạn** (lâu không dùng, đổi mật khẩu, bị thu hồi): `claude` sẽ đòi login. Login lại rồi `cswitch save <tên>` để cập nhật.
- Trước mỗi lần sửa `~/.claude.json`, tool lưu bản sao `~/.claude.json.cswitch.bak`.
- **Môi trường đã kiểm chứng:** Windows 11 + PowerShell 5.1 + Claude Code `.exe` (winget); `claude.cmd` kiểu npm và đường dẫn có dấu cách/tiếng Việt đã test bằng claude giả. Chưa test: PowerShell 7, macOS, Linux thật. Bản bash tránh cú pháp bash 4+ (macOS mặc định bash 3.2) nhưng chưa chạy trên bash 3.2 thật.
- Tool dựa vào cách Claude Code lưu login (Anthropic không công bố). Nếu bản Claude Code mới đổi cách lưu, tool có thể hỏng.

## Chính sách và bảo mật

- `~/.claude-profiles/` **chứa token**. Không commit, không gửi qua chat/email, không đồng bộ lên cloud. Repo này đã `.gitignore` nó.
- **Chỉ dùng để mỗi người tự chuyển giữa các tài khoản của chính mình, trên máy của mình.** Không dùng để nhiều người dùng chung một tài khoản.
- Theo [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) của Claude Code: đăng nhập OAuth dành cho người mua gói thuê lấy dùng bình thường;
  bên thứ ba không được thu thập, lưu hay chuyển tiếp thông tin đăng nhập hoặc token phiên Claude.ai. Anthropic có quyền xử lý mà không báo trước.
  Tool này chỉ lưu và khôi phục token của chính bạn rồi chạy `claude` bản gốc, nhưng không có điều khoản nào nói thẳng về việc này: nếu cần chắc chắn, hỏi Anthropic hoặc quản trị viên tổ chức.

## Khi gặp lỗi

| Hiện tượng | Cách xử lý |
|---|---|
| `cswitch` / `cc` không được nhận | Chưa **đóng hẳn** ứng dụng terminal rồi mở lại sau khi sửa PATH, hoặc PATH sai. |
| `Cần python3` (macOS/Linux) | Cài python3 (macOS: `xcode-select --install`). |
| macOS hiện hộp thoại Keychain | Chọn **Always Allow** để `security` đọc/ghi mục `Claude Code-credentials`. |
| `claude` vẫn đòi login sau `use` | Chạy `cswitch doctor` (macOS/Linux). Nếu "Nơi lưu token" là `none`, tool không thấy token: login rồi `save` lại. Nếu dùng `CLAUDE_CONFIG_DIR`, cần đặt biến đó trước khi chạy `cswitch`. |
| `cc -s b` đòi login | Chưa kiểm chứng rằng Claude ghi/đọc token trong `CLAUDE_CONFIG_DIR`. Báo lại thông báo; tạm dùng `cc b`. |
| Hết limit mà `cc` không tự chuyển | Xem giới hạn ở mục failover; kiểm tra hook `StopFailure` đã có trong `settings.json` và phiên được mở bằng `cc`. |
| macOS: tên service Keychain khác | Đặt `CSWITCH_KEYCHAIN_SERVICE` bằng tên đúng. Xem tên bằng Keychain Access, tìm "claude". |
| Email hiển thị sai tài khoản | Còn phiên Claude đang chạy ghi đè. Thoát hết, `cswitch use` lại. |
| Hook báo lỗi `node` không được nhận (mỗi lần mở phiên) | Plugin dùng `node` để chạy hook. Cài Node.js (bản bất kỳ từ 18 trở lên), hoặc bản Claude Code cài riêng không kèm node thì cần cài thêm. Lỗi này không chặn phiên nhưng tự lưu token và failover sẽ không chạy. |
| Lệnh gõ sai tên báo "Lệnh không rõ" | Đúng như thiết kế. Gõ `cswitch` (không tham số) để xem menu và danh sách lệnh. |
| Muốn quay về như chưa dùng tool | Xoá `~/.claude-profiles/`, bỏ thư mục tool khỏi PATH và xoá các hook của `cswitch` trong `settings.json`. Claude Code không bị ảnh hưởng. |

Khi báo lỗi trên macOS/Linux, gửi kèm kết quả của `cswitch doctor` (không chứa token).

## Biến môi trường (tuỳ chọn)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Thư mục config của Claude Code (nếu bạn đã đổi) |
| `CSWITCH_STORE` | `~/.claude-profiles` | Nơi lưu profile |
| `CSWITCH_KEYCHAIN_SERVICE` | `Claude Code-credentials` | Tên mục Keychain trên macOS |
| `CSWITCH_ORDER` | (theo tên) | Thứ tự ưu tiên khi tự chuyển lúc hết limit, ví dụ `c,a,b` |
| `CSWITCH_COOLDOWN_MIN` | `60` | Số phút bỏ qua một profile sau khi nó hết limit |
| `CSWITCH_FLAG` | (do `cc` đặt) | File cờ giữa hook `flag` và `cc`; không tự đặt |
