'use strict';
// Sinh assets/icon.png (512) và assets/icon.ico từ assets/icon.svg bằng chính Electron.
// Chạy: npx electron scripts/gen-icons.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'assets');
const SIZES = [16, 32, 48, 64, 128, 256, 512];

async function render(svg, size) {
  const win = new BrowserWindow({ show: false, width: size, height: size, useContentSize: true, transparent: true, frame: false, webPreferences: { offscreen: false } });
  const tmp = path.join(require('os').tmpdir(), 'aisw-icon-' + size + '.html');
  fs.writeFileSync(tmp, '<html><body style="margin:0;background:transparent"><img src="' + require('url').pathToFileURL(path.join(root, 'icon.svg')).href + '" width="' + size + '" height="' + size + '"></body></html>');
  await win.loadFile(tmp);
  await new Promise(r => setTimeout(r, 400));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  win.destroy(); await new Promise(r => setTimeout(r, 300));
  return img.resize({ width: size, height: size }).toPNG();
}

function ico(pngs) {   // ICO chứa ảnh PNG (Windows Vista trở lên)
  const n = pngs.length, head = Buffer.alloc(6 + 16 * n);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(n, 4);
  let off = head.length;
  pngs.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i;
    head[o] = size >= 256 ? 0 : size; head[o + 1] = size >= 256 ? 0 : size; head[o + 2] = 0; head[o + 3] = 0;
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(png.length, o + 8); head.writeUInt32LE(off, o + 12);
    off += png.length;
  });
  return Buffer.concat([head, ...pngs.map(p => p.png)]);
}

app.on('window-all-closed', () => {});   // không thoát khi cửa sổ vẽ tạm đóng
app.whenReady().then(async () => {
  try {
    const svg = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8');
    const out = [];
    for (const s of SIZES) out.push({ size: s, png: await render(svg, s) });
    fs.writeFileSync(path.join(root, 'icon.png'), out.find(x => x.size === 512).png);
    fs.writeFileSync(path.join(root, 'icon.ico'), ico(out.filter(x => [16, 32, 48, 64, 128, 256].includes(x.size))));
    console.log('Đã tạo icon.png và icon.ico');
  } catch (e) { console.error("LỖI:", e && e.message); } finally { app.quit(); }
});
