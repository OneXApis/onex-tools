<#
cswitch - lưu & chuyển nhanh giữa nhiều tài khoản Claude Code (Windows)

  cswitch save <tên>            Lưu tài khoản ĐANG đăng nhập thành profile <tên>
  cswitch use <tên>             Chuyển sang profile <tên>
  cswitch sync [quiet]           Tự lưu: cập nhật token cho profile đang khớp, tự tạo profile cho tài khoản mới
  cswitch rename <cũ> <mới>     Đổi tên profile
  cswitch side <tên>            (dùng bởi cc -s) tạo/làm mới thư mục config riêng của profile, in ra đường dẫn
  cswitch prune [số ngày]       Liệt kê profile quá N ngày chưa sync (mặc định 30), hỏi từng cái trước khi xoá
  cswitch list                  Liệt kê profile (dấu * là đang dùng)
  cswitch current               Cho biết đang đăng nhập tài khoản nào
  cswitch remove <tên>          Xoá profile
  cswitch                       Chọn profile từ menu

Xem README.md để biết cách cài hook tự động và lệnh `cc`.
#>
param(
    [Parameter(Position = 0)][string]$Cmd,
    [Parameter(Position = 1)][string]$Name,
    [Parameter(Position = 2)][string]$Name2
)
$ErrorActionPreference = 'Stop'

$ClaudeDir  = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME '.claude' }
$CredFile   = Join-Path $ClaudeDir '.credentials.json'
$StateFile  = if ($env:CLAUDE_CONFIG_DIR) { Join-Path $ClaudeDir '.claude.json' } else { Join-Path $HOME '.claude.json' }
$Store      = if ($env:CSWITCH_STORE) { $env:CSWITCH_STORE } else { Join-Path $HOME '.claude-profiles' }
New-Item -ItemType Directory -Force $Store | Out-Null

function Read-Json($p) { Get-Content $p -Raw -Encoding UTF8 | ConvertFrom-Json }
function Write-Utf8($p, $text) { [IO.File]::WriteAllText($p, $text, (New-Object Text.UTF8Encoding $false)) }

function Get-CurrentAccount {
    if (-not (Test-Path $StateFile)) { return $null }
    (Read-Json $StateFile).oauthAccount
}
function Profile-Dir($n) { Join-Path $Store $n }
function Test-Name($n) { if ($n -notmatch '^[\w.-]+$') { throw "Tên profile chỉ gồm chữ, số, _ . -" } }

# Mốc "lưu lần cuối" (epoch giây) ghi trong <profile>\.synced
function Get-Now { [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() }
function Touch-Synced($d) { [IO.File]::WriteAllText((Join-Path $d '.synced'), [string](Get-Now)) }
function Get-SyncedAt($d) {
    $f = Join-Path $d '.synced'
    if (Test-Path $f) { try { return [long]((Get-Content $f -Raw).Trim()) } catch { } }
    $o = Join-Path $d 'oauthAccount.json'
    if (Test-Path $o) { return (New-Object DateTimeOffset((Get-Item $o).LastWriteTimeUtc)).ToUnixTimeSeconds() }
    0
}
function Format-Age($ts) {
    if (-not $ts) { return '?' }
    $s = (Get-Now) - $ts
    if ($s -lt 60) { 'vừa xong' }
    elseif ($s -lt 3600) { "$([int][math]::Floor($s / 60)) phút trước" }
    elseif ($s -lt 86400) { "$([int][math]::Floor($s / 3600)) giờ trước" }
    else { "$([int][math]::Floor($s / 86400)) ngày trước" }
}

function Save-Profile($n) {
    Test-Name $n
    if (-not (Test-Path $CredFile)) { throw "Chưa đăng nhập (không thấy $CredFile). Chạy 'claude' để login trước." }
    $acc = Get-CurrentAccount
    if (-not $acc) { throw "Không thấy oauthAccount trong $StateFile. Hãy login bằng 'claude' trước." }
    $d = Profile-Dir $n
    New-Item -ItemType Directory -Force $d | Out-Null
    Copy-Item $CredFile (Join-Path $d 'credentials.json') -Force
    Write-Utf8 (Join-Path $d 'oauthAccount.json') ($acc | ConvertTo-Json -Depth 20)
    Touch-Synced $d
}

# Tìm profile khớp với tài khoản đang đăng nhập (theo accountUuid)
function Find-ActiveProfile {
    $acc = Get-CurrentAccount
    if (-not $acc) { return $null }
    foreach ($d in Get-ChildItem $Store -Directory) {
        $f = Join-Path $d.FullName 'oauthAccount.json'
        if ((Test-Path $f) -and ((Read-Json $f).accountUuid -eq $acc.accountUuid)) { return $d.Name }
    }
    $null
}

function Use-Profile($n) {
    $d = Profile-Dir $n
    if (-not (Test-Path (Join-Path $d 'credentials.json'))) { throw "Không có profile '$n'. Xem: cswitch list" }
    if (Get-Process -Name claude -ErrorAction SilentlyContinue) {
        Write-Warning "Đang có tiến trình claude chạy. Nên thoát hết trước khi switch (nó sẽ ghi đè token khi refresh)."
    }
    # 1) Ghi ngược token mới nhất (refresh token có thể đã xoay) vào profile đang active
    $active = Find-ActiveProfile
    if ($active -and (Test-Path $CredFile)) {
        Copy-Item $CredFile (Join-Path (Profile-Dir $active) 'credentials.json') -Force
        Touch-Synced (Profile-Dir $active)
    }
    # 2) Áp profile đích
    Copy-Item (Join-Path $d 'credentials.json') $CredFile -Force
    $newAcc = Read-Json (Join-Path $d 'oauthAccount.json')
    if (Test-Path $StateFile) {
        $state = Read-Json $StateFile
        if ($state.PSObject.Properties['oauthAccount']) { $state.oauthAccount = $newAcc }
        else { $state | Add-Member -NotePropertyName oauthAccount -NotePropertyValue $newAcc }
        Copy-Item $StateFile "$StateFile.cswitch.bak" -Force
        Write-Utf8 $StateFile ($state | ConvertTo-Json -Depth 50)
    } else {
        Write-Utf8 $StateFile ((@{ oauthAccount = $newAcc; hasCompletedOnboarding = $true }) | ConvertTo-Json -Depth 20)
    }
    Write-Host "Đã chuyển sang '$n' ($($newAcc.emailAddress) - $($newAcc.planDisplayName))" -ForegroundColor Green
}

# Tự lưu. Trả về @{Action='updated'|'created'|'skipped'; Name=...}
function Sync-Profile {
    if (-not (Test-Path $CredFile)) { return @{ Action = 'skipped'; Name = $null } }
    $acc = Get-CurrentAccount
    if (-not $acc -or -not $acc.accountUuid) { return @{ Action = 'skipped'; Name = $null } }
    $active = Find-ActiveProfile
    if ($active) {
        $d = Profile-Dir $active
        Copy-Item $CredFile (Join-Path $d 'credentials.json') -Force
        Write-Utf8 (Join-Path $d 'oauthAccount.json') ($acc | ConvertTo-Json -Depth 20)
        Touch-Synced $d
        return @{ Action = 'updated'; Name = $active }
    }
    $base = ($acc.emailAddress -split '@')[0] -replace '[^\w.-]', '_'
    if (-not $base) { $base = 'account' }
    $n = $base; $i = 2
    while (Test-Path (Profile-Dir $n)) { $n = "$base-$i"; $i++ }
    Save-Profile $n
    return @{ Action = 'created'; Name = $n }
}

# Chế độ tách biệt (cc -s): mỗi profile có một thư mục config riêng <profile>\side để chạy song song
# với tài khoản chính. Trả về đường dẫn thư mục đó.
function Ensure-Side($n) {
    Test-Name $n
    $d = Profile-Dir $n
    $pc = Join-Path $d 'credentials.json'
    if (-not (Test-Path $pc)) { throw "Không có profile '$n'. Xem: cswitch list" }
    $side = Join-Path $d 'side'
    $sc = Join-Path $side '.credentials.json'
    if (-not (Test-Path $sc)) {
        New-Item -ItemType Directory -Force $side | Out-Null
        $acc = Read-Json (Join-Path $d 'oauthAccount.json')
        if (Test-Path $StateFile) { $st = Read-Json $StateFile } else { $st = [pscustomobject]@{ hasCompletedOnboarding = $true } }
        if ($st.PSObject.Properties['oauthAccount']) { $st.oauthAccount = $acc }
        else { $st | Add-Member -NotePropertyName oauthAccount -NotePropertyValue $acc }
        Write-Utf8 (Join-Path $side '.claude.json') ($st | ConvertTo-Json -Depth 50)
        $ms = Join-Path $ClaudeDir 'settings.json'
        if (Test-Path $ms) { Copy-Item $ms (Join-Path $side 'settings.json') -Force }
        Copy-Item $pc $sc -Force
    } elseif ((Get-Item $pc).LastWriteTimeUtc -gt (Get-Item $sc).LastWriteTimeUtc) {
        # profile mới hơn (đã được dùng/làm mới ở chỗ khác) -> lấy bản mới
        Copy-Item $pc $sc -Force
    }
    $side
}

function List-Profiles {
    $active = Find-ActiveProfile
    $items = Get-ChildItem $Store -Directory | ForEach-Object {
        $f = Join-Path $_.FullName 'oauthAccount.json'
        $a = if (Test-Path $f) { Read-Json $f } else { $null }
        [pscustomobject]@{
            Active  = if ($_.Name -eq $active) { '*' } else { '' }
            Name    = $_.Name
            Email   = $a.emailAddress
            Plan    = $a.planDisplayName
            Synced  = Format-Age (Get-SyncedAt $_.FullName)
        }
    }
    if (-not $items) { Write-Host "Chưa có profile. Dùng: cswitch save <tên>"; return @() }
    $items | Format-Table -AutoSize | Out-Host
    $items
}

# Hook StopFailure: khi hết limit thì báo cho 'cc' (người giám sát) qua file cờ. Không in gì, luôn exit 0.
if ($Cmd -eq 'flag') {
    try {
        if ($env:CSWITCH_FLAG) {
            $j = [Console]::In.ReadToEnd() | ConvertFrom-Json
            if ($j.error -eq 'rate_limit') { [IO.File]::WriteAllText($env:CSWITCH_FLAG, "rate_limit $(Get-Date -Format o)") }
        }
    } catch { }
    exit 0
}

# Chế độ im lặng cho hook: không in gì, không bao giờ làm hook thất bại
if ($Cmd -eq 'sync' -and $Name -eq 'quiet') {
    try { [void](Sync-Profile) } catch { }
    exit 0
}

switch ($Cmd) {
    'save'    { if (-not $Name) { throw "Thiếu tên: cswitch save <tên>" }
                Save-Profile $Name
                $a = Get-CurrentAccount
                Write-Host "Đã lưu '$Name' = $($a.emailAddress)" -ForegroundColor Green }
    'use'     { if (-not $Name) { throw "Thiếu tên: cswitch use <tên>" }; Use-Profile $Name }
    'sync'    { $r = Sync-Profile
                switch ($r.Action) {
                    'updated' { Write-Host "Đã cập nhật token cho '$($r.Name)'" -ForegroundColor Green }
                    'created' { Write-Host "Tài khoản mới: đã tạo profile '$($r.Name)' (đổi tên: cswitch rename $($r.Name) <tên mới>)" -ForegroundColor Green }
                    default   { Write-Host "Không có gì để lưu (chưa đăng nhập)." } } }
    'rename'  { if (-not $Name -or -not $Name2) { throw "Dùng: cswitch rename <cũ> <mới>" }
                Test-Name $Name2
                if (-not (Test-Path (Profile-Dir $Name))) { throw "Không có profile '$Name'" }
                if (Test-Path (Profile-Dir $Name2)) { throw "Profile '$Name2' đã tồn tại" }
                Rename-Item (Profile-Dir $Name) $Name2
                Write-Host "Đã đổi '$Name' -> '$Name2'" -ForegroundColor Green }
    'side'    { if (-not $Name) { throw "Thiếu tên: cswitch side <tên>" }; Ensure-Side $Name }
    'list'    { [void](List-Profiles) }
    'prune'   { $days = 30
                if ($Name) { if ($Name -notmatch '^\d+$') { throw "Dùng: cswitch prune [số ngày]" }; $days = [int]$Name }
                $cut = (Get-Now) - ($days * 86400)
                $active = Find-ActiveProfile
                $stale = @(Get-ChildItem $Store -Directory | Where-Object { $_.Name -ne $active -and (Get-SyncedAt $_.FullName) -lt $cut })
                if ($stale.Count -eq 0) { Write-Host "Không có profile nào quá $days ngày chưa sync."; break }
                foreach ($d in $stale) {
                    Write-Host "$($d.Name)  (lưu lần cuối: $(Format-Age (Get-SyncedAt $d.FullName)))"
                    $ok = Read-Host "Xoá '$($d.Name)'? (y/N)"
                    if ($ok -match '^[yY]') { Remove-Item $d.FullName -Recurse -Force; Write-Host "Đã xoá '$($d.Name)'" -ForegroundColor Green }
                } }
    'current' { $a = Get-CurrentAccount
                if (-not $a) { Write-Host "Chưa đăng nhập" } else {
                    $p = Find-ActiveProfile
                    Write-Host "$($a.emailAddress) ($($a.planDisplayName))  profile: $(if ($p) { $p } else { '(chưa lưu - chạy cswitch sync)' })" } }
    { $_ -in 'remove','rm' } { if (-not $Name) { throw "Thiếu tên" }
                Remove-Item (Profile-Dir $Name) -Recurse -Force; Write-Host "Đã xoá '$Name'" }
    default   { if ($Cmd) { throw "Lệnh không rõ '$Cmd'. Các lệnh: save, use, sync, rename, prune, list, current, remove" }
                $items = @(List-Profiles | Where-Object { $_ -is [pscustomobject] })
                if ($items.Count -gt 0) {
                    $pick = Read-Host "Nhập tên profile để chuyển (Enter để bỏ qua)"
                    if ($pick) { Use-Profile $pick }
                } }
}
