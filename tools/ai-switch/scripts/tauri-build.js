'use strict';
// Dựng bộ cài bản Tauri (lõi Rust): chuẩn bị giao diện từ renderer/, chạy Tauri CLI, chép file ra dist-tauri/ với tên chuẩn.
// Dùng: node scripts/tauri-build.js        Windows: dist-tauri/AI-Switch-Setup-<v>-x64.exe;  macOS: dist-tauri/AI-Switch-<v>-<chip>.dmg (CHƯA kiểm chứng)
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const app = path.join(root, 'rust', 'app');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const run = (cmd, args, cwd, shell = false) => { const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell }); if (r.status !== 0) { console.error('Thất bại: ' + cmd + ' ' + args.join(' ')); process.exit(r.status || 1); } };

run(process.execPath, [path.join(__dirname, 'prepare-tauri-ui.js')], root);
const bundles = process.platform === 'win32' ? 'nsis' : process.platform === 'darwin' ? 'dmg' : 'appimage';
run('npx', ['--yes', '@tauri-apps/cli@2', 'build', '--bundles', bundles], app, process.platform === 'win32');   // npx là .cmd trên Windows

const bdir = path.join(root, 'rust', 'target', 'release', 'bundle');
const out = path.join(root, 'dist-tauri');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const pick = (sub, ext) => { const d = path.join(bdir, sub); return (fs.existsSync(d) ? fs.readdirSync(d) : []).filter(f => f.endsWith(ext) && f.includes('_' + pkg.version + '_')).map(f => path.join(d, f)); };   // chỉ lấy đúng phiên bản vừa dựng, không lấy bản cũ còn sót
let src, name;
if (process.platform === 'win32') { [src] = pick('nsis', '-setup.exe'); name = `AI-Switch-Setup-${pkg.version}-x64.exe`; }
else if (process.platform === 'darwin') { [src] = pick('dmg', '.dmg'); name = `AI-Switch-${pkg.version}-${process.arch === 'arm64' ? 'arm64' : 'x64'}.dmg`; }
else { [src] = pick('appimage', '.AppImage'); name = `AI-Switch-${pkg.version}-x64.AppImage`; }
if (!src) { console.error('Không thấy bộ cài vừa dựng trong ' + bdir); process.exit(1); }
fs.copyFileSync(src, path.join(out, name));
console.log('Đã tạo dist-tauri/' + name + ' (' + (fs.statSync(path.join(out, name)).size / 1048576).toFixed(2) + ' MiB)');

// Dòng lệnh aisw (lõi Rust, một file, không cần Node): đi kèm bản phát hành để dùng `aisw claude`, hook, script.
run('cargo', ['build', '--release', '-p', 'aisw'], path.join(root, 'rust'));
const cliSrc = path.join(root, 'rust', 'target', 'release', process.platform === 'win32' ? 'aisw.exe' : 'aisw');
const cliName = process.platform === 'win32' ? `aisw-${pkg.version}-x64.exe` : `aisw-${pkg.version}-${process.platform === 'darwin' ? (process.arch === 'arm64' ? 'macos-arm64' : 'macos-x64') : 'linux-x64'}`;
fs.copyFileSync(cliSrc, path.join(out, cliName));
console.log('Đã tạo dist-tauri/' + cliName + ' (' + (fs.statSync(path.join(out, cliName)).size / 1048576).toFixed(2) + ' MiB)');
