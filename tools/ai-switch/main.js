'use strict';
const { app, BrowserWindow, ipcMain, dialog, session, nativeTheme } = require('electron');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeCore } = require('./core');
const { makeUiSync } = require('./uisync');

const HOME = process.env.AI_SWITCH_HOME || os.homedir();   // AI_SWITCH_HOME chỉ dùng để kiểm thử
const core = makeCore(HOME);
const ui = makeUiSync(HOME);
let win;

const PROVIDERS = Object.keys(core.providers);
const checkP = p => { if (!PROVIDERS.includes(p)) throw new Error('Nhà cung cấp không hợp lệ'); return p; };

// Mọi lỗi trả về dạng { ok:false, error } để giao diện hiện thông báo, không văng ra ngoài.
const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => {
  try { return { ok: true, data: await fn(...a) }; } catch (e) { return { ok: false, error: e.message || String(e) }; }
});

function claudeRunning() {
  try {
    if (process.platform !== 'win32') return false;
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq claude.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    return /claude\.exe/i.test(out);
  } catch { return false; }
}

handle('providers', () => PROVIDERS.map(id => ({ id, label: core.providers[id].label, parallel: !!core.providers[id].sideEnv })));
handle('overview', p => { checkP(p); return { current: core.current(p), profiles: core.list(p), claudeRunning: p === 'claude' && claudeRunning() }; });
handle('save', (p, name) => core.save(checkP(p), name));
handle('use', (p, name) => core.use(checkP(p), name));
handle('sync', p => core.sync(checkP(p)));
handle('rename', (p, a, b) => core.rename(checkP(p), a, b));
handle('remove', async (p, name) => {
  checkP(p); core.checkName(name);
  const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Huỷ', 'Xoá'], defaultId: 0, cancelId: 0, message: `Xoá profile '${name}'?`, detail: 'Chỉ xoá bản lưu của công cụ này. Tài khoản trên máy và trên dịch vụ không bị ảnh hưởng.' });
  if (r.response !== 1) return { cancelled: true };
  core.remove(p, name); return { cancelled: false };
});

handle('launch', (p, name, parallel) => {
  checkP(p); core.checkName(name);
  const prov = core.providers[p];
  const env = { ...process.env };
  if (parallel) {
    if (!prov.sideEnv) throw new Error(prov.label + ' chưa hỗ trợ chạy song song');
    env[prov.sideEnv] = core.side(p, name);
  } else {
    core.use(p, name);
  }
  if (process.platform === 'win32') {
    // Mở cửa sổ cmd riêng, chạy lệnh CLI. bin lấy từ danh sách cố định, không từ người dùng.
    spawn('cmd.exe', ['/c', 'start', `"${prov.label}"`, 'cmd', '/k', prov.bin], { env, cwd: os.homedir(), detached: true, stdio: 'ignore', windowsHide: false }).unref();
  } else if (process.platform === 'darwin') {
    spawn('osascript', ['-e', `tell application "Terminal" to do script "${Object.entries(parallel ? { [prov.sideEnv]: env[prov.sideEnv] } : {}).map(([k, v]) => `export ${k}='${String(v).replace(/'/g, '')}';`).join(' ')} ${prov.bin}"`], { detached: true, stdio: 'ignore' }).unref();
  } else {
    throw new Error('Mở terminal tự động mới hỗ trợ Windows và macOS');
  }
  return { launched: true };
});

handle('ui-export', async () => {
  const bundle = ui.exportBundle();
  const r = await dialog.showSaveDialog(win, { title: 'Lưu cấu hình giao diện', defaultPath: path.join(os.homedir(), 'Desktop', 'claude-ui.json'), filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { cancelled: true };
  fs.writeFileSync(r.filePath, JSON.stringify(bundle, null, 2));
  return { cancelled: false, file: r.filePath, count: Object.keys(bundle.files).length };
});

handle('ui-import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Chọn file cấu hình giao diện', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return { cancelled: true };
  if (fs.statSync(r.filePaths[0]).size > 2 * 1024 * 1024) throw new Error('File quá lớn');
  const bundle = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  const plan = ui.plan(bundle);
  const ask = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Huỷ', 'Nhập'], defaultId: 0, cancelId: 0, checkboxLabel: 'Đặt cả status line nếu chưa có', checkboxChecked: false,
    message: `Ghi ${plan.files.length} file vào thư mục .claude${plan.theme ? ' và đặt theme ' + plan.theme : ''}?`,
    detail: plan.files.join('\n') + '\n\nFile cũ sẽ được sao lưu với đuôi .bak-<thời gian>.',
  });
  if (ask.response !== 1) return { cancelled: true };
  return { cancelled: false, ...ui.importBundle(bundle, { setStatusLine: ask.checkboxChecked }) };
});

function createWindow() {
  win = new BrowserWindow({
    width: +process.env.AI_SWITCH_W || 900, height: +process.env.AI_SWITCH_H || 680, minWidth: 360, minHeight: 480, title: 'AI Switch', backgroundColor: '#12141a', icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Chế độ kiểm thử: chụp màn hình rồi thoát (AI_SWITCH_SHOT=<file>).
  if (process.env.AI_SWITCH_SHOT) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      try {
        if (process.env.AI_SWITCH_EVAL) { await win.webContents.executeJavaScript(process.env.AI_SWITCH_EVAL); await new Promise(r => setTimeout(r, 700)); }
        let img;
        for (let i = 0; i < 5 && !img; i++) { try { img = await win.webContents.capturePage(); } catch { await new Promise(r => setTimeout(r, 500)); } }
        if (img) fs.writeFileSync(process.env.AI_SWITCH_SHOT, img.toPNG());
      } finally { app.quit(); }
    }, 1500));
  }
}

if (process.env.AI_SWITCH_SHOT) app.disableHardwareAcceleration();   // chụp ảnh ổn định hơn khi kiểm thử
app.whenReady().then(() => {
  if (process.env.AI_SWITCH_THEME) nativeTheme.themeSource = process.env.AI_SWITCH_THEME;   // chỉ để kiểm thử
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
