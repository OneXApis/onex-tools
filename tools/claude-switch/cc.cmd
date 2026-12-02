@echo off
rem PowerShell -File hiểu "-" đứng một mình là tên tham số (lỗi), nên đổi "cc -" thành "cc --keep"
if "%~1"=="-" goto keep
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0cc.ps1" %*
exit /b %errorlevel%
:keep
for /f "tokens=1,*" %%a in ("%*") do powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0cc.ps1" --keep %%b
exit /b %errorlevel%