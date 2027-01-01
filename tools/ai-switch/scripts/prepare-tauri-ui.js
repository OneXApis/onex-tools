'use strict';
// Dựng thư mục giao diện cho vỏ Tauri (rust/app/ui-dist) từ renderer/ DÙNG CHUNG với bản Electron:
//  - thêm tauri-api.js: cùng bề mặt window.api như preload.js nhưng gọi lệnh `ipc` của Tauri (sinh từ chính preload.js nên không lệch);
//  - nới CSP đúng một chỗ: cho phép kênh IPC của Tauri (ipc: và http://ipc.localhost) trong connect-src.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'rust', 'app', 'ui-dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'assets'), { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'renderer'))) fs.copyFileSync(path.join(root, 'renderer', f), path.join(out, f));
fs.copyFileSync(path.join(root, 'assets', 'icon.svg'), path.join(out, 'assets', 'icon.svg'));

// index.html dùng ../assets/icon.svg (đường dẫn của Electron); trong gói Tauri ảnh nằm ở assets/icon.svg cạnh index.html
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:";
for (const page of ['index.html', 'tray.html']) {
  let html = fs.readFileSync(path.join(out, page), 'utf8').replace('../assets/icon.svg', 'assets/icon.svg');
  if (!html.includes(csp)) throw new Error(`CSP trong renderer/${page} đã đổi; hãy cập nhật scripts/prepare-tauri-ui.js`);
  html = html.replace(csp, csp + '; connect-src ipc: http://ipc.localhost');
  html = html.replace('<script src="theme-init.js"></script>', '<script src="tauri-api.js"></script>\n<script src="theme-init.js"></script>');
  fs.writeFileSync(path.join(out, page), html);
}

// tauri-api.js = shim + thân preload.js (bỏ dòng require electron)
const pre = fs.readFileSync(path.join(root, 'preload.js'), 'utf8').split('\n').filter(l => !/require\('electron'\)|^const call = |^'use strict'/.test(l)).join('\n');
const shim = `'use strict';
// Sinh tự động bởi scripts/prepare-tauri-ui.js từ preload.js. Đừng sửa tay.
const contextBridge = { exposeInMainWorld: (n, o) => { window[n] = o; } };
const ipcRenderer = { on: (ch, fn) => { window.__TAURI__.event.listen(ch, e => fn(e, e.payload)); } };
const call = (ch, ...a) => window.__TAURI__.core.invoke('ipc', { channel: ch, args: a });
`;
fs.writeFileSync(path.join(out, 'tauri-api.js'), shim + pre);
console.log('Đã dựng ' + path.relative(root, out) + ' (' + fs.readdirSync(out).length + ' mục)');
