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
elseif ($rest.Count -gt 0 -and $rest[0] -eq '-') { $keep = $true; $rest = @($rest | Select-Object -Skip 1) }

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

# Chạy claude; khi thoát (kể cả Ctrl+C) tự sync để token đã làm mới không bị mất
$code = 0
try {
    & claude @rest
    $code = $LASTEXITCODE
} finally {
    try { & $cs sync quiet | Out-Null } catch { }
}
exit $code
