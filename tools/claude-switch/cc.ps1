<#
cc - chuyển tài khoản Claude Code và mở claude trong một bước

  cc                  Hiện menu chọn profile, rồi mở claude
  cc <tên>            Chuyển sang profile <tên> (đổi tài khoản chính), rồi mở claude
  cc -s <tên>         Chạy <tên> TÁCH BIỆT, song song với tài khoản chính (không đổi tài khoản chính)
  cc -s               Như trên nhưng chọn từ menu
  cc -                Giữ tài khoản hiện tại, mở claude
  cc <tên> --resume   Mọi tham số sau tên được chuyển cho claude
  cc --resume         Tham số bắt đầu bằng '-': không đổi tài khoản, chuyển thẳng cho claude
#>
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$cs = Join-Path $here 'cswitch.ps1'
$Store = if ($env:CSWITCH_STORE) { $env:CSWITCH_STORE } else { Join-Path $HOME '.claude-profiles' }

function Get-Profiles {
    if (-not (Test-Path $Store)) { return @() }
    @(Get-ChildItem $Store -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'oauthAccount.json') } | ForEach-Object {
        $a = Get-Content (Join-Path $_.FullName 'oauthAccount.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        [pscustomobject]@{ Name = $_.Name; Email = $a.emailAddress; Plan = $a.planDisplayName; Uuid = $a.accountUuid }
    })
}
function Get-ActiveUuid {
    $s = Join-Path $HOME '.claude.json'
    if ($env:CLAUDE_CONFIG_DIR) { $s = Join-Path $env:CLAUDE_CONFIG_DIR '.claude.json' }
    if (-not (Test-Path $s)) { return $null }
    (Get-Content $s -Raw -Encoding UTF8 | ConvertFrom-Json).oauthAccount.accountUuid
}

$rest = @($args)
$side = $false
$keep = $false
$target = $null
if ($rest.Count -gt 0 -and $rest[0] -eq '-s') { $side = $true; $rest = @($rest | Select-Object -Skip 1) }
if ($rest.Count -gt 0 -and $rest[0] -notlike '-*') { $target = $rest[0]; $rest = @($rest | Select-Object -Skip 1) }
elseif ($rest.Count -gt 0 -and $rest[0] -in '-', '--keep') { $keep = $true; $rest = @($rest | Select-Object -Skip 1) }

if (-not $target -and -not $keep -and ($side -or $rest.Count -eq 0)) {
    $profiles = Get-Profiles
    if ($profiles.Count -gt 0) {
        $au = Get-ActiveUuid
        Write-Host "Chọn tài khoản:"
        for ($i = 0; $i -lt $profiles.Count; $i++) {
            $p = $profiles[$i]
            Write-Host ("  {0}) {1}{2,-14} {3} ({4})" -f ($i + 1), $(if ($p.Uuid -eq $au) { '* ' } else { '  ' }), $p.Name, $p.Email, $p.Plan)
        }
        $pick = Read-Host $(if ($side) { "Số hoặc tên" } else { "Số hoặc tên (Enter = giữ tài khoản hiện tại)" })
        if ($pick -match '^\d+$') {
            $idx = [int]$pick - 1
            if ($idx -lt 0 -or $idx -ge $profiles.Count) { Write-Error "Số không hợp lệ"; exit 1 }
            $target = $profiles[$idx].Name
        } elseif ($pick) { $target = $pick }
    }
}

# ---- Chế độ tách biệt: chạy song song, không đổi tài khoản chính ----
if ($side) {
    if (-not $target) { Write-Error "Cần tên profile: cc -s <tên>"; exit 1 }
    $match = Get-Profiles | Where-Object { $_.Name -eq $target }
    if (-not $match) { Write-Error "Không có profile '$target'. Xem: cswitch list"; exit 1 }
    if ($match.Uuid -eq (Get-ActiveUuid)) {
        Write-Host "'$target' cũng đang là tài khoản chính. Chạy cùng một tài khoản ở hai nơi có thể làm token xoay lệch nhau." -ForegroundColor Yellow
        $ok = Read-Host "Vẫn chạy tách biệt? (y/N)"
        if ($ok -notmatch '^[yY]') { Write-Host "Đã huỷ."; exit 1 }
    }
    $sd = (& $cs side $target) | Select-Object -Last 1
    Write-Host "Chạy tách biệt '$target'  (CLAUDE_CONFIG_DIR=$sd)" -ForegroundColor DarkGray
    $old = $env:CLAUDE_CONFIG_DIR
    $env:CLAUDE_CONFIG_DIR = $sd
    $code = 0
    try {
        & claude @rest
        $code = $LASTEXITCODE
    } finally {
        try { & $cs sync quiet | Out-Null } catch { }     # vẫn trong env của thư mục tách biệt
        $env:CLAUDE_CONFIG_DIR = $old
    }
    exit $code
}

# ---- Chế độ thường: đổi tài khoản chính ----
if ($target) {
    $profiles = Get-Profiles
    $match = $profiles | Where-Object { $_.Name -eq $target }
    if (-not $match) { Write-Error "Không có profile '$target'. Xem: cswitch list"; exit 1 }
    if ($match.Uuid -ne (Get-ActiveUuid)) {
        if (Get-Process -Name claude -ErrorAction SilentlyContinue) {
            Write-Host "Đang có phiên claude khác chạy. Đổi tài khoản lúc này có thể bị phiên đó ghi đè token." -ForegroundColor Yellow
            Write-Host "Gợi ý: dùng 'cc -s $target' để chạy tách biệt, không đổi tài khoản chính." -ForegroundColor Yellow
            $ok = Read-Host "Vẫn đổi sang '$target'? (y/N)"
            if ($ok -notmatch '^[yY]') { Write-Host "Đã huỷ."; exit 1 }
        }
        & $cs use $target
        if ($LASTEXITCODE -gt 0) { exit $LASTEXITCODE }
    } else {
        Write-Host "Đang dùng sẵn '$target'." -ForegroundColor DarkGray
    }
}

# Cảnh báo: plugin cswitch chạy hook bằng node; thiếu node thì tự lưu token và failover im lặng không chạy
try {
    $cd = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME '.claude' }
    $st = Join-Path $cd 'settings.json'
    if (-not (Get-Command node -CommandType Application -ErrorAction SilentlyContinue) -and (Test-Path $st) -and ((Get-Content $st -Raw -Encoding UTF8) -match 'cswitch@')) {
        Write-Host "Cảnh báo: plugin cswitch đang bật nhưng không thấy 'node' trong PATH. Hook tự lưu token và tự chuyển khi hết limit sẽ KHÔNG chạy. Cài Node.js (https://nodejs.org) rồi mở lại terminal." -ForegroundColor Yellow
    }
} catch { }

# Chạy claude dưới sự giám sát. Hook StopFailure (cswitch flag) tạo file cờ khi hết limit;
# thấy cờ thì tắt claude và mở lại bằng tài khoản kế tiếp với --continue.
function Quote-Arg($a) { if ($a -match '[\s"]') { '"' + ($a -replace '"', '\"') + '"' } else { $a } }
function Run-Claude($cargs, $flag) {
    # Chỉ lấy .exe/.cmd: cài bằng npm có cả claude.cmd và claude.ps1, mà Get-Command mặc định chọn .ps1 (không chạy được qua cmd /c)
    $cmd = Get-Command claude -CommandType Application -ErrorAction Stop | Select-Object -First 1
    $src = $cmd.Source
    $qa = @($cargs | ForEach-Object { Quote-Arg "$_" })
    if ($src -match '\.exe$') { $file = $src; $al = $qa }
    else {   # .cmd/.bat: cmd /c bỏ cặp ngoặc kép ngoài cùng, nên phải bọc cả lệnh thêm một lần nữa để đường dẫn có dấu cách không bị cắt
        $file = $env:ComSpec
        $al = '/c ""' + $src + '"' + $(if ($qa.Count) { ' ' + ($qa -join ' ') } else { '' }) + '"'
    }
    # Không truyền -ArgumentList khi rỗng: Start-Process từ chối mảng rỗng (chạy 'claude' trơn, không tham số)
    $sp = @{ FilePath = $file; NoNewWindow = $true; PassThru = $true }
    if (@($al).Count -gt 0) { $sp.ArgumentList = $al }
    $p = Start-Process @sp
    [void]$p.Handle
    $limit = $false
    while (-not $p.HasExited) {
        if (Test-Path $flag) {
            Start-Sleep -Seconds 3          # để người dùng đọc thông báo lỗi
            if (-not $p.HasExited) {
                $ErrorActionPreference = 'Continue'      # taskkill báo lỗi nếu tiến trình vừa thoát; không để lỗi đó dừng cc
                try { & taskkill.exe /T /F /PID $p.Id *> $null } catch { }
                $ErrorActionPreference = 'Stop'
            }
            $limit = $true; break
        }
        Start-Sleep -Milliseconds 500
    }
    if (-not $limit -and (Test-Path $flag)) { $limit = $true }   # claude tự thoát ngay sau lỗi (vd. chế độ -p) trước khi kịp thấy cờ
    if ($limit) { $e = [char]27; [Console]::Write("$e[?25h$e[?2004l$e[?1000l$e[?1049l") }   # trả terminal về trạng thái thường
    $code = 0; if (-not $limit) { $p.WaitForExit(); $code = $p.ExitCode }
    [pscustomobject]@{ Limit = $limit; Code = $code }
}

$flag = Join-Path ([IO.Path]::GetTempPath()) "cswitch-limit-$PID.flag"
$env:CSWITCH_FLAG = $flag

# Nhớ profile nào vừa hết limit (file $Store\.limits, mỗi dòng: tên<TAB>epoch) để lần sau bỏ qua trong CSWITCH_COOLDOWN_MIN phút (mặc định 60)
$LimitFile = Join-Path $Store '.limits'
$CoolMin = 60; if ($env:CSWITCH_COOLDOWN_MIN -match '^\d+$') { $CoolMin = [int]$env:CSWITCH_COOLDOWN_MIN }
function Get-Now { [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() }
function Get-Limited {    # hashtable tên -> epoch, chỉ những cái còn trong thời gian chờ
    $h = @{}
    if (Test-Path $LimitFile) {
        foreach ($l in (Get-Content $LimitFile -Encoding UTF8 -ErrorAction SilentlyContinue)) {
            $f = $l -split "`t"
            if ($f.Count -eq 2 -and $f[1] -match '^\d+$' -and ((Get-Now) - [int64]$f[1]) -lt ($CoolMin * 60)) { $h[$f[0]] = [int64]$f[1] }
        }
    }
    $h
}
function Mark-Limited($name) {
    try {
        $h = Get-Limited; $h[$name] = Get-Now
        if (-not (Test-Path $Store)) { New-Item -ItemType Directory $Store | Out-Null }
        $lines = $h.GetEnumerator() | ForEach-Object { "$($_.Key)`t$($_.Value)" }
        [IO.File]::WriteAllText($LimitFile, (($lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false))
    } catch { }
}
function Order-Profiles($list) {   # CSWITCH_ORDER=a,b,c: các tên này đứng trước, còn lại giữ thứ tự theo tên
    $order = @(); if ($env:CSWITCH_ORDER) { $order = @($env:CSWITCH_ORDER -split '[,; ]+' | Where-Object { $_ }) }
    $first = @(foreach ($o in $order) { $list | Where-Object { $_.Name -eq $o } })
    @($first) + @($list | Where-Object { $order -notcontains $_.Name })
}

$tried = @()
$code = 0
try {
    while ($true) {
        Remove-Item $flag -Force -ErrorAction SilentlyContinue
        try { $r = Run-Claude $rest $flag } finally { try { & $cs sync quiet | Out-Null } catch { } }
        if (-not $r.Limit) { $code = $r.Code; break }
        $profiles = Get-Profiles
        $cur = $profiles | Where-Object { $_.Uuid -eq (Get-ActiveUuid) } | Select-Object -First 1
        if ($cur) { $tried += $cur.Name; Mark-Limited $cur.Name }
        $limited = Get-Limited
        $cands = @(Order-Profiles $profiles | Where-Object { $tried -notcontains $_.Name -and -not $limited.ContainsKey($_.Name) })
        if ($cands.Count -eq 0) {
            $info = ($profiles | Where-Object { $limited.ContainsKey($_.Name) } | ForEach-Object {
                $mins = [int](((Get-Now) - $limited[$_.Name]) / 60); "$($_.Name) (hết limit $mins phút trước)" }) -join ', '
            Write-Host ("`nTất cả tài khoản đã lưu đều đang hết limit: $info. Hãy đợi limit reset rồi chạy lại. (Chờ tối đa $CoolMin phút trước khi tự thử lại; đổi bằng CSWITCH_COOLDOWN_MIN)") -ForegroundColor Red
            $code = 1; break
        }
        $next = $cands[0]
        if ($cands.Count -ge 2 -and -not [Console]::IsInputRedirected) {
            Write-Host "`nHết limit ở '$($cur.Name)'. Chọn tài khoản để chuyển sang:" -ForegroundColor Yellow
            for ($i = 0; $i -lt $cands.Count; $i++) { Write-Host ("  {0}) {1,-14} {2} ({3})" -f ($i + 1), $cands[$i].Name, $cands[$i].Email, $cands[$i].Plan) }
            $pick = Read-Host "Số hoặc tên (Enter = $($next.Name), q = thoát)"
            if ($pick -eq 'q') { $code = 1; break }
            if ($pick -match '^\d+$' -and [int]$pick -ge 1 -and [int]$pick -le $cands.Count) { $next = $cands[[int]$pick - 1] }
            elseif ($pick) { $m = $cands | Where-Object { $_.Name -eq $pick }; if ($m) { $next = $m } else { Write-Host "Không có '$pick', dùng '$($next.Name)'." } }
        }
        Write-Host "`nHết limit ở '$($cur.Name)'. Chuyển sang '$($next.Name)' và nối lại cuộc trò chuyện..." -ForegroundColor Yellow
        & $cs use $next.Name
        if ($LASTEXITCODE -gt 0) { $code = $LASTEXITCODE; break }
        if (-not ($rest | Where-Object { $_ -in '--continue', '-c', '--resume', '-r' })) { $rest = @('--continue') + $rest }
    }
} finally {
    Remove-Item $flag -Force -ErrorAction SilentlyContinue
    Remove-Item Env:CSWITCH_FLAG -ErrorAction SilentlyContinue
}
exit $code
