#!/usr/bin/env python3
"""Ký Developer ID, notarize và đóng gói app macOS từ BẤT KỲ hệ điều hành nào (đã dùng trên Windows cho 0.7.2).
Khoá ký không rời máy này; chỉ file app được gửi cho Apple. Cần: cargo install apple-codesign --version 0.29.0 --locked
Dùng: python scripts/sign-mac.py <app.tar.gz> <file zip kết quả> [--keys ~/.signing]
Thư mục khoá: signing.p12, password.txt, notary.json (tạo bằng: rcodesign encode-app-store-connect-api-key). Xem docs/SIGNING-MAC.md."""
import argparse, os, plistlib, subprocess, sys, tarfile, tempfile, time, zipfile

a = argparse.ArgumentParser(); a.add_argument('tar'); a.add_argument('out'); a.add_argument('--cli', nargs=2, metavar=('VAO', 'RA'), help='ký và notarize thêm file lệnh aisw'); a.add_argument('--keys', default=os.path.expanduser('~/.signing')); a = a.parse_args()
ENT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'rust', 'app', 'Entitlements.plist')
key = lambda n: os.path.join(a.keys, n)
for n in ('signing.p12', 'password.txt', 'notary.json'):
    if not os.path.isfile(key(n)): sys.exit(f'Thiếu {n} trong {a.keys}')

def run(*c):
    r = subprocess.run(['rcodesign', *c], capture_output=True, text=True, encoding='utf-8', errors='replace')
    if r.returncode: sys.exit(f'rcodesign {c[0]} thất bại:\n' + '\n'.join((r.stdout + r.stderr).splitlines()[-15:]))
    return r.stdout + r.stderr

with tempfile.TemporaryDirectory() as t:
    with tarfile.open(a.tar) as f: f.extractall(t, filter='data')
    app = os.path.join(t, 'AI Switch.app')
    with open(os.path.join(app, 'Contents', 'Info.plist'), 'rb') as f: info = plistlib.load(f)
    if 'NSAppleEventsUsageDescription' not in info: sys.exit('Info.plist thiếu NSAppleEventsUsageDescription: nút mở Terminal sẽ bị macOS từ chối')
    if not os.path.isfile(os.path.join(app, 'Contents', 'MacOS', 'aisw')): sys.exit('App thiếu lệnh aisw đi kèm: Dự án và Auto Switch không mở được phiên trong Terminal')
    pw = os.path.join(t, 'pw')
    with open(key('password.txt')) as s, open(pw, 'w', newline='') as f: f.write(s.read().strip())
    base = ['sign', '--p12-file', key('signing.p12'), '--p12-password-file', pw, '--for-notarization']
    try:
        run(*base, '--entitlements-xml-file', ENT, app)
        if a.cli: run(*base, a.cli[0], a.cli[1])
    finally: os.remove(pw)
    print('Đã ký, đang chờ Apple notarize...', flush=True)
    run('notary-submit', '--api-key-file', key('notary.json'), '--staple', '--max-wait-seconds', '900', app)
    if not os.path.isfile(os.path.join(app, 'Contents', 'CodeResources')): sys.exit('Chưa gắn được chứng nhận notarize')
    # zip giữ quyền thực thi kiểu Unix (Windows không có quyền này nên phải ghi rõ)
    with zipfile.ZipFile(a.out, 'w', zipfile.ZIP_DEFLATED) as z:
        for r, d, fs in os.walk(app):
            d.sort(); arc = os.path.relpath(r, t).replace(os.sep, '/')
            i = zipfile.ZipInfo(arc + '/', time.localtime()[:6]); i.create_system = 3; i.external_attr = (0o40755 << 16) | 0x10; z.writestr(i, b'')
            for n in sorted(fs):
                i = zipfile.ZipInfo(arc + '/' + n, time.localtime()[:6]); i.create_system = 3; i.compress_type = zipfile.ZIP_DEFLATED
                i.external_attr = (0o100000 | (0o755 if arc.endswith('/MacOS') else 0o644)) << 16
                with open(os.path.join(r, n), 'rb') as f: z.writestr(i, f.read())
    if a.cli:   # file lệnh rời không gắn được chứng nhận, macOS tra trực tuyến
        cz = os.path.join(t, 'cli.zip')
        with zipfile.ZipFile(cz, 'w', zipfile.ZIP_DEFLATED) as z, open(a.cli[1], 'rb') as f:
            i = zipfile.ZipInfo('aisw', time.localtime()[:6]); i.create_system = 3; i.external_attr = 0o100755 << 16; z.writestr(i, f.read())
        run('notary-submit', '--api-key-file', key('notary.json'), '--wait', '--max-wait-seconds', '900', cz)
print(f'Xong: {a.out} ({os.path.getsize(a.out)} byte). Kiểm tra trên máy Mac: spctl --assess --type execute --verbose=4 "AI Switch.app"')
