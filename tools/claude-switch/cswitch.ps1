<#
cswitch - lưu & chuyển nhanh giữa nhiều tài khoản Claude Code (không cần login lại)

  cswitch save <tên>     Lưu tài khoản ĐANG đăng nhập thành profile <tên>
  cswitch use <tên>      Chuyển sang profile <tên>
  cswitch list           Liệt kê profile (đánh dấu cái đang dùng)
  cswitch current        Cho biết đang đăng nhập tài khoản nào
  cswitch remove <tên>   Xoá profile
  cswitch                Chọn profile từ menu

Cách dùng lần đầu:
  1. claude  (login tài khoản A) -> thoát  -> cswitch save a
  2. claude  (/logout, login tài khoản B) -> thoát -> cswitch save b
  3. Từ đó: cswitch use a / cswitch use b

Lưu ý: hãy thoát Claude Code trước khi switch (phiên đang chạy giữ token cũ trong bộ nhớ).
Profile lưu tại ~\.claude-profiles\ (chứa token - đừng commit/chia sẻ).
#>
param(
    [Parameter(Position = 0)][string]$Cmd,
    [Parameter(Position = 1)][string]$Name
)
$ErrorActionPreference = 'Stop'

$ClaudeDir  = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME '.claude' }
$CredFile   = Join-Path $ClaudeDir '.credentials.json'
$StateFile  = if ($env:CLAUDE_CONFIG_DIR) { Join-Path $ClaudeDir '.claude.json' } else { Join-Path $HOME '.claude.json' }
$Store      = Join-Path $HOME '.claude-profiles'
New-Item -ItemType Directory -Force $Store | Out-Null

function Read-Json($p) { Get-Content $p -Raw -Encoding UTF8 | ConvertFrom-Json }
function Write-Utf8($p, $text) { [IO.File]::WriteAllText($p, $text, (New-Object Text.UTF8Encoding $false)) }

function Get-CurrentAccount {
    if (-not (Test-Path $StateFile)) { return $null }
    (Read-Json $StateFile).oauthAccount
}
function Profile-Dir($n) { Join-Path $Store $n }

function Save-Profile($n) {
    if ($n -notmatch '^[\w.-]+$') { throw "Tên profile chỉ gồm chữ, số, _ . -" }
    if (-not (Test-Path $CredFile)) { throw "Chưa đăng nhập (không thấy $CredFile). Chạy 'claude' để login trước." }
    $acc = Get-CurrentAccount
    if (-not $acc) { throw "Không thấy oauthAccount trong $StateFile. Hãy login bằng 'claude' trước." }
    $d = Profile-Dir $n
    New-Item -ItemType Directory -Force $d | Out-Null
    Copy-Item $CredFile (Join-Path $d 'credentials.json') -Force
    Write-Utf8 (Join-Path $d 'oauthAccount.json') ($acc | ConvertTo-Json -Depth 20)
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
    }
    # 2) Áp profile đích
    Copy-Item (Join-Path $d 'credentials.json') $CredFile -Force
    $newAcc = Read-Json (Join-Path $d 'oauthAccount.json')
    if (Test-Path $StateFile) {
        $state = Read-Json $StateFile
        if ($state.PSObject.Properties['oauthAccount']) { $state.oauthAccount = $newAcc }
        else { $state | Add-Member -NotePropertyName oauthAccount -NotePropertyValue $newAcc }
        $bak = "$StateFile.cswitch.bak"
        Copy-Item $StateFile $bak -Force
        Write-Utf8 $StateFile ($state | ConvertTo-Json -Depth 50)
    } else {
        Write-Utf8 $StateFile ((@{ oauthAccount = $newAcc; hasCompletedOnboarding = $true }) | ConvertTo-Json -Depth 20)
    }
    Write-Host "Đã chuyển sang '$n' ($($newAcc.emailAddress) - $($newAcc.planDisplayName))" -ForegroundColor Green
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
        }
    }
    if (-not $items) { Write-Host "Chưa có profile. Dùng: cswitch save <tên>"; return @() }
    $items | Format-Table -AutoSize | Out-Host
    $items
}

switch ($Cmd) {
    'save'    { if (-not $Name) { throw "Thiếu tên: cswitch save <tên>" }
                Save-Profile $Name
                $a = Get-CurrentAccount
                Write-Host "Đã lưu '$Name' = $($a.emailAddress)" -ForegroundColor Green }
    'use'     { if (-not $Name) { throw "Thiếu tên: cswitch use <tên>" }; Use-Profile $Name }
    'list'    { [void](List-Profiles) }
    'current' { $a = Get-CurrentAccount
                if (-not $a) { Write-Host "Chưa đăng nhập" } else {
                    $p = Find-ActiveProfile
                    Write-Host "$($a.emailAddress) ($($a.planDisplayName))  profile: $(if ($p) { $p } else { '(chưa lưu - chạy cswitch save <tên>)' })" } }
    { $_ -in 'remove','rm' } { if (-not $Name) { throw "Thiếu tên" }
                Remove-Item (Profile-Dir $Name) -Recurse -Force; Write-Host "Đã xoá '$Name'" }
    default   { $items = @(List-Profiles | Where-Object { $_ -is [pscustomobject] })
                if ($items.Count -gt 0) {
                    $pick = Read-Host "Nhập tên profile để chuyển (Enter để bỏ qua)"
                    if ($pick) { Use-Profile $pick }
                } }
}
