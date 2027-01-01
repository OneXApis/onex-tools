'use strict';
// Vỏ Tauri dùng chung giao diện với bản Electron. Test này chặn các lỗi lệch giữa hai bên mà không cần dựng ứng dụng:
//  - mọi kênh IPC mà preload.js gọi đều có nhánh xử lý trong rust/app/src/main.rs (và ngược lại không thừa kênh lạ);
//  - giao diện sinh ra cho Tauri có CSP nới đúng một chỗ và nạp cầu nối trước mã khác;
//  - phiên bản ở bản Rust khớp package.json.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { checkVersions } = require('../scripts/check-release');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('mọi kênh IPC của preload.js đều có nhánh trong bộ định tuyến Rust', () => {
  const channels = [...read('preload.js').matchAll(/call\('([a-z-]+)'/g)].map(m => m[1]);
  assert.ok(channels.length >= 35, 'đọc được danh sách kênh: ' + channels.length);
  const rust = read('rust/app/src/main.rs');
  const handled = new Set([...rust.matchAll(/^\s*"([a-z-]+)"(?: \| "[a-z-]+")* =>/gm)].map(m => m[1]));
  const missing = [...new Set(channels)].filter(c => !handled.has(c));
  assert.deepStrictEqual(missing, [], 'kênh chưa có ở phía Rust: ' + missing.join(', '));
});

test('prepare-tauri-ui: sinh cầu nối từ preload.js, nới CSP đúng một chỗ, nạp cầu nối trước mã khác', () => {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'prepare-tauri-ui.js')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const out = 'rust/app/ui-dist/';
  const html = read(out + 'index.html');
  assert.ok(html.includes("connect-src ipc: http://ipc.localhost"), 'CSP cho phép IPC của Tauri');
  assert.ok(!/unsafe-inline|unsafe-eval/.test(html), 'không nới CSP thêm');
  assert.ok(html.indexOf('tauri-api.js') > 0 && html.indexOf('tauri-api.js') < html.indexOf('theme-init.js'));
  assert.ok(html.includes('src="assets/icon.svg"') && fs.existsSync(path.join(root, out, 'assets', 'icon.svg')));
  const api = read(out + 'tauri-api.js');
  const names = s => [...s.matchAll(/^\s{2}([a-zA-Z]+):/gm)].map(m => m[1]).sort();
  assert.deepStrictEqual(names(api), names(read('preload.js')), 'cùng bề mặt window.api với preload.js');
  assert.ok(!/require\(|ipcRenderer\.invoke/.test(api.replace(/^const ipcRenderer.*$/m, '')), 'không còn mã riêng của Electron');
});

test('phiên bản của bản Rust khớp package.json; bắt được lệch phiên bản', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual(checkVersions({ version: pkg.version, cargoToml: read('rust/Cargo.toml'), tauriConf: read('rust/app/tauri.conf.json') }), []);
  const bad = checkVersions({ version: '1.2.3', cargoToml: '[workspace.package]\nversion = "1.2.2"\n', tauriConf: '{"version":"1.2.4"}' });
  assert.strictEqual(bad.length, 2);
});

test('khoá quyền Tauri: chỉ core:default, không cấp quyền plugin cho trang web', () => {
  const cap = JSON.parse(read('rust/app/capabilities/default.json'));
  assert.deepStrictEqual(cap.permissions, ['core:default']);
  assert.deepStrictEqual(cap.windows, ['main', 'tray']);
  const conf = JSON.parse(read('rust/app/tauri.conf.json'));
  assert.strictEqual(conf.app.windows.length, 0, 'cửa sổ tạo bằng mã (đặt kích thước/chủ đề theo môi trường)');
});

test('bộ cài Windows và macOS mang theo aisw (Dự án và Auto Switch mở phiên bằng lệnh này)', () => {
  assert.deepStrictEqual(JSON.parse(read('rust/app/sidecar.conf.json')).bundle.externalBin, ['../target/side/aisw']);
  const b = read('scripts/tauri-build.js');
  assert.ok(b.includes("'--config', 'sidecar.conf.json'") && /x86_64'\) \+ '-pc-windows-msvc'/.test(b) && b.includes("'universal-apple-darwin'"));
  assert.ok(JSON.parse(read('rust/app/tauri.linux.conf.json')).bundle.linux.deb.files['/usr/bin/aisw']);
});
