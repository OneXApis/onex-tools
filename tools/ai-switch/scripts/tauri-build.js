'use strict';
// Dựng bộ cài bản Tauri (lõi Rust): chuẩn bị giao diện từ renderer/, chạy Tauri CLI, chép file ra dist-tauri/ với tên chuẩn.
// Dùng: node scripts/tauri-build.js   Windows: .exe;  macOS: .dmg gộp cả chip Apple và Intel;  Linux: .AppImage và .deb. Kèm dòng lệnh aisw.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const app = path.join(root, 'rust', 'app');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const run = (cmd, args, cwd, shell = false) => { const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell }); if (r.status !== 0) { console.error('Thất bại: ' + cmd + ' ' + args.join(' ')); process.exit(r.status || 1); } };

run(process.execPath, [path.join(__dirname, 'prepare-tauri-ui.js')], root);
const { platform, arch } = process, rust = path.join(root, 'rust');
const out = path.join(root, 'dist-tauri');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const put = (src, name) => { fs.copyFileSync(src, path.join(out, name)); console.log('Đã tạo dist-tauri/' + name + ' (' + (fs.statSync(path.join(out, name)).size / 1048576).toFixed(2) + ' MiB)'); };
const V = pkg.version;

// Dòng lệnh aisw (lõi Rust, một file, không cần Node) dựng trước: gói .deb mang theo nó.
// macOS: một file chạy được cả chip Apple lẫn Intel. Linux: ghép tĩnh (musl) để chạy trên mọi bản phân phối.
const MAC = ['aarch64-apple-darwin', 'x86_64-apple-darwin'], MUSL = (arch === 'arm64' ? 'aarch64' : 'x86_64') + '-unknown-linux-musl';
if (platform === 'darwin') {
  run('rustup', ['target', 'add', ...MAC]);
  for (const t of MAC) run('cargo', ['build', '--release', '-p', 'aisw', '--target', t], rust);
  const uni = path.join(rust, 'target', 'aisw-universal');
  run('lipo', ['-create', '-output', uni, ...MAC.map(t => path.join(rust, 'target', t, 'release', 'aisw'))]);
  put(uni, `aisw-${V}-macos-universal`);
} else if (platform === 'linux') {
  run('rustup', ['target', 'add', MUSL]);
  run('cargo', ['build', '--release', '-p', 'aisw', '--target', MUSL], rust);
  const bin = path.join(rust, 'target', MUSL, 'release', 'aisw');
  fs.mkdirSync(path.join(rust, 'target', 'deb'), { recursive: true }); fs.copyFileSync(bin, path.join(rust, 'target', 'deb', 'aisw')); fs.chmodSync(path.join(rust, 'target', 'deb', 'aisw'), 0o755);
  put(bin, `aisw-${V}-linux-${arch}`);
} else {
  run('cargo', ['build', '--release', '-p', 'aisw'], rust);
  put(path.join(rust, 'target', 'release', 'aisw.exe'), `aisw-${V}-x64.exe`);
}

// Ứng dụng mang theo aisw để mở phiên trong terminal (Dự án, Auto Switch). Tauri cần một file cho mỗi kiến trúc; .deb đã kèm aisw riêng, AppImage dùng bản cài ngoài.
const side = path.join(rust, 'target', 'side'), extra = [];
if (platform !== 'linux') {
  fs.mkdirSync(side, { recursive: true });
  const put1 = (src, triple) => fs.copyFileSync(src, path.join(side, 'aisw-' + triple + (platform === 'win32' ? '.exe' : '')));
  if (platform === 'win32') put1(path.join(rust, 'target', 'release', 'aisw.exe'), (arch === 'arm64' ? 'aarch64' : 'x86_64') + '-pc-windows-msvc');
  else { for (const t of MAC) put1(path.join(rust, 'target', t, 'release', 'aisw'), t); put1(path.join(rust, 'target', 'aisw-universal'), 'universal-apple-darwin'); }
  extra.push('--config', 'sidecar.conf.json');
}
const args = platform === 'win32' ? ['--bundles', 'nsis'] : platform === 'darwin' ? ['--bundles', 'app,dmg', '--target', 'universal-apple-darwin'] : ['--bundles', 'appimage,deb'];
run('npx', ['--yes', '@tauri-apps/cli@2', 'build', ...args, ...extra], app, platform === 'win32');   // npx là .cmd trên Windows
const bdir = path.join(rust, 'target', ...(platform === 'darwin' ? ['universal-apple-darwin'] : []), 'release', 'bundle');
const pick = (sub, ext) => {   // chỉ lấy đúng phiên bản vừa dựng, không lấy bản cũ còn sót
  const d = path.join(bdir, sub), f = (fs.existsSync(d) ? fs.readdirSync(d) : []).find(f => f.endsWith(ext) && f.includes('_' + V + '_'));
  if (!f) { console.error(`Không thấy bộ cài *${ext} vừa dựng trong ${d}`); process.exit(1); } return path.join(d, f);
};
if (platform === 'win32') put(pick('nsis', '-setup.exe'), `AI-Switch-Setup-${V}-x64.exe`);
else if (platform === 'darwin') {
  put(pick('dmg', '.dmg'), `AI-Switch-${V}-universal.dmg`);
  run('tar', ['-C', path.join(bdir, 'macos'), '-czf', path.join(out, 'app-de-ky.tar.gz'), 'AI Switch.app']);   // đầu vào của scripts/sign-mac.py
} else { put(pick('appimage', '.AppImage'), `AI-Switch-${V}-linux-${arch}.AppImage`); put(pick('deb', '.deb'), `AI-Switch-${V}-linux-${arch}.deb`); }
