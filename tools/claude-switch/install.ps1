<#
Cài claude-switch trên Windows (chạy lại nhiều lần vẫn an toàn):
  - thêm thư mục tool vào PATH của user (nếu chưa có)
  - in các bước còn lại (đăng nhập từng tài khoản, cài plugin hook)
Dùng:  powershell -ExecutionPolicy Bypass -File install.ps1
#>
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$user = [Environment]::GetEnvironmentVariable('Path', 'User')
$parts = @($user -split ';' | Where-Object { $_ })
if ($parts | Where-Object { $_.TrimEnd('\') -ieq $dir.TrimEnd('\') }) {
    Write-Host "PATH đã có: $dir"
} else {
    [Environment]::SetEnvironmentVariable('Path', (($parts + $dir) -join ';'), 'User')
    Write-Host "Đã thêm vào PATH của user: $dir"
}
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
if (-not (Get-Command claude -ErrorAction SilentlyContinue)) { Write-Host "Cảnh báo: chưa thấy lệnh 'claude' trong PATH." -ForegroundColor Yellow }

Write-Host @"

Việc còn lại:
  1. ĐÓNG HẲN ứng dụng terminal rồi mở lại (tab mới chưa đủ), kiểm tra:  cswitch current
  2. Lưu từng tài khoản (mỗi tài khoản đăng nhập một lần):
       cswitch save a          # tài khoản đang login
       claude                  # /login tài khoản khác, rồi thoát
       cswitch save b
  3. Bật tự lưu + failover bằng plugin (trong Claude Code):
       /plugin marketplace add OneXApis/onex-tools
       /plugin install claude-switch@onex-tools
  4. Mở Claude bằng 'cc' thay vì 'claude'.
"@
