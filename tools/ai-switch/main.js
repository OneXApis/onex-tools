'use strict';
const { app, BrowserWindow, ipcMain, dialog, session, nativeTheme, clipboard } = require('electron');
const { stripTestEnv } = require('./hooks');
const strippedHooks = stripTestEnv(process.env, app.isPackaged);   // phải chạy trước khi nạp core.js (đọc AI_SWITCH_* khi khởi tạo)
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeCore } = require('./core');
const { makeUiSync } = require('./uisync');
const { fail } = require('./errors');
const H = require('./health');
const { createLogger, redact } = require('./log');
const { compatState, TESTED } = require('./compat');
const { buildReport, summarize } = require('./diagnostics');

const HOME = process.env.AI_SWITCH_HOME || os.homedir();   // AI_SWITCH_HOME chỉ dùng để kiểm thử
const MSG = {
  vi: { cancel: 'Huỷ', del: 'Xoá', delMsg: n => `Xoá profile '${n}'?`, dedupe: 'Dọn bản trùng', dedupeMsg: n => `Xoá ${n} bản lưu trùng?`, dedupeLine: (e, k, r) => `${e}: giữ '${k}', xoá ${r}`, delDetail: 'Chỉ xoá bản lưu của công cụ này. Tài khoản trên máy và trên dịch vụ không bị ảnh hưởng.', saveTitle: 'Lưu cấu hình giao diện', openTitle: 'Chọn file cấu hình giao diện', imp: 'Nhập', setSl: 'Đặt cả status line nếu chưa có', impMsg: (n, th) => `Ghi ${n} file vào thư mục .claude${th ? ' và đặt theme ' + th : ''}?`, impDetail: 'File cũ sẽ được sao lưu với đuôi .bak-<thời gian>.' },
  en: { cancel: 'Cancel', del: 'Delete', delMsg: n => `Delete profile '${n}'?`, dedupe: 'Remove duplicates', dedupeMsg: n => `Delete ${n} duplicate saved copies?`, dedupeLine: (e, k, r) => `${e}: keep '${k}', delete ${r}`, delDetail: "This only deletes this tool's saved copy. The account on this computer and on the service is not affected.", saveTitle: 'Save appearance settings', openTitle: 'Choose an appearance settings file', imp: 'Import', setSl: 'Also set the status line if none exists', impMsg: (n, th) => `Write ${n} files into the .claude folder${th ? ' and set the theme to ' + th : ''}?`, impDetail: 'Old files are backed up with a .bak-<time> suffix.' },
};
const L = lang => MSG[lang === 'en' ? 'en' : 'vi'];
if (process.env.AI_SWITCH_HOME) app.setPath('userData', path.join(HOME, '.electron-data'));   // kiểm thử: không đụng cài đặt thật
const core = makeCore(HOME);
const ui = makeUiSync(HOME);
const log = createLogger({ dir: path.join(app.getPath('userData'), 'logs'), home: HOME });
log.info('khởi động', { version: app.getVersion(), packaged: app.isPackaged, platform: process.platform, arch: process.arch, electron: process.versions.electron, testHooksRemoved: strippedHooks.length });
process.on('uncaughtException', e => log.error('uncaughtException ' + ((e && e.stack) || e)));
process.on('unhandledRejection', e => log.error('unhandledRejection ' + ((e && e.stack) || e)));
let win;

const PROVIDERS = Object.keys(core.providers);
const checkP = p => { if (!PROVIDERS.includes(p)) throw fail('badProvider', 'Nhà cung cấp không hợp lệ'); return p; };

// Mọi lỗi trả về dạng { ok:false, error } để giao diện hiện thông báo, không văng ra ngoài.
const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => {
  try { return { ok: true, data: await fn(...a) }; } catch (e) { log.warn('ipc ' + ch + ' lỗi', { code: e.code, message: e.message }); return { ok: false, error: e.message || String(e), code: e.code, params: e.params }; }
});

let runCache = { at: 0, v: false };
function claudeRunning() {
  if (process.platform !== 'win32') return Promise.resolve(false);
  if (Date.now() - runCache.at < 5000) return Promise.resolve(runCache.v);
  return new Promise(resolve => {
    execFile('tasklist', ['/FI', 'IMAGENAME eq claude.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 4000 }, (err, out) => {
      runCache = { at: Date.now(), v: !err && /claude\.exe/i.test(out) }; resolve(runCache.v);
    });
  });
}

handle('providers', () => PROVIDERS.map(id => ({ id, label: core.providers[id].label, parallel: !!core.providers[id].sideEnv, check: !!core.providers[id].check })));
// Phiên bản CLI: chạy "<lệnh> --version" (đối số cố định, không từ người dùng), nhớ 5 phút. Dòng lệnh Windows có thể là .cmd nên dùng shell ở Windows.
const cliCache = {};
function cliInfo(id) {
  const c = cliCache[id]; if (c && Date.now() - c.at < 5 * 60 * 1000) return Promise.resolve(c.v);
  if (process.env.AI_SWITCH_CLAUDE_BIN && id === 'claude') return Promise.resolve({ ...compatState(id, '2.1.0'), tested: true });   // kiểm thử: dùng Claude giả
  return new Promise(resolve => {
    // Windows: CLI cài bằng npm là .cmd nên phải chạy qua cmd.exe. Lệnh là hằng số trong providers (không từ người dùng); dựng chuỗi lệnh thủ công thay vì shell:true để tránh cảnh báo DEP0190.
    const bin = core.providers[id].bin, opts = { encoding: 'utf8', windowsHide: true, timeout: 5000 };
    const run = process.platform === 'win32' ? [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', bin + ' --version'], { ...opts, windowsVerbatimArguments: true }] : [bin, ['--version'], opts];
    execFile(...run, (err, out, errOut) => {
      const missing = !!err && (err.code === 'ENOENT' || /not recognized|not found|cannot find|no such file/i.test(String(errOut) + String(err.message)));
      const v = { ...compatState(id, err ? '' : out, !missing), tested: !!TESTED[id] };
      cliCache[id] = { at: Date.now(), v }; resolve(v);
    });
  });
}
handle('overview', async p => { checkP(p); return { current: core.current(p), profiles: core.list(p), claudeRunning: p === 'claude' && await claudeRunning() }; });
// Tách khỏi overview: đọc phiên bản CLI có thể chậm hoặc treo (tối đa 5 giây), không được làm danh sách tài khoản hiện chậm theo.
handle('cli-info', p => cliInfo(checkP(p)));
handle('app-info', () => ({ version: app.getVersion(), packaged: app.isPackaged }));
// Báo cáo chẩn đoán: số lượng và trạng thái, không bao giờ chứa token; email và thư mục người dùng bị che.
handle('diagnostics', async () => {
  const clis = {}; for (const id of PROVIDERS) { const c = await cliInfo(id); clis[id] = { version: c.version, state: c.state }; }
  const providers = PROVIDERS.map(id => summarize(id, core.list(id), core.current(id)));
  return buildReport({ app: { version: app.getVersion(), packaged: app.isPackaged, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, platform: process.platform, arch: process.arch, osVersion: os.release(), locale: app.getLocale() }, clis, providers, logTail: log.tail(80) }, HOME);
});
handle('copy-text', text => { clipboard.writeText(redact(String(text).slice(0, 200000), HOME)); return true; });
handle('save-text', async (text, lang) => {
  const r = await dialog.showSaveDialog(win, { title: L(lang).saveTitle, defaultPath: path.join(os.homedir(), 'Desktop', 'ai-switch-diagnostics.txt'), filters: [{ name: 'Text', extensions: ['txt'] }] });
  if (r.canceled || !r.filePath) return { cancelled: true };
  fs.writeFileSync(r.filePath, redact(String(text).slice(0, 200000), HOME)); return { cancelled: false, file: r.filePath };
});
handle('save', (p, name) => core.save(checkP(p), name));
handle('dedupe-plan', p => core.dupPlan(checkP(p)));
handle('dedupe', p => core.dedupe(checkP(p)));
handle('use', (p, name) => core.use(checkP(p), name));
handle('sync', p => core.sync(checkP(p)));
handle('rename', (p, a, b) => core.rename(checkP(p), a, b));
handle('remove', (p, name) => { checkP(p); core.checkName(name); core.remove(p, name); return { cancelled: false }; });

// Mở cửa sổ terminal chạy một lệnh cố định (không bao giờ ghép chuỗi từ người dùng).
function openTerminal(prov, argv, extraEnv) {
  if (process.env.AI_SWITCH_NO_TERMINAL) return;   // chỉ để kiểm thử
  const win = process.platform === 'win32';
  const spec = H.terminalSpawn(process.platform, prov.label, argv, win ? { ...process.env, ...extraEnv } : extraEnv, HOME);
  if (!spec) throw fail('noTerminal', 'Mở terminal tự động mới hỗ trợ Windows và macOS');
  spawn(spec.file, spec.args, spec.options).unref();
}

handle('launch', (p, name, parallel) => {
  checkP(p); core.checkName(name);
  const prov = core.providers[p];
  const env = { ...process.env };
  if (parallel) {
    if (!prov.sideEnv) throw fail('noParallel', prov.label + ' chưa hỗ trợ chạy song song', { label: prov.label });
    env[prov.sideEnv] = core.side(p, name);
  } else {
    core.use(p, name);
  }
  openTerminal(prov, [prov.bin], env);
  return { launched: true };
});

// Đăng nhập tài khoản mới: với Claude và Codex chạy trong thư mục tạm, không đổi tài khoản chính.
// Đăng nhập tài khoản mới. opts: { email (điền sẵn trang đăng nhập), legacy (chạy claude tương tác nếu cách nhanh không nhận ra) }.
// Claude Code và Codex đăng nhập trong thư mục tạm, không đổi tài khoản chính.
handle('login-start', (p, opts) => {
  checkP(p); const prov = core.providers[p];
  const o = { email: opts && typeof opts.email === 'string' ? opts.email.trim() : '', legacy: !!(opts && opts.legacy) };
  const argv = core.loginCommand(p, o);
  log.info('login-start', { p, relogin: !!o.email, legacy: o.legacy });
  if (!prov.sideEnv) { openTerminal(prov, argv, {}); return { id: null, manual: true }; }
  const { id, dir } = core.pendingStart(p);
  openTerminal(prov, argv, { [prov.sideEnv]: dir });
  if (process.env.AI_SWITCH_FAKE_LOGIN && process.env.AI_SWITCH_HOME) {   // chỉ để kiểm thử giao diện
    setTimeout(() => {
      const w = (f, x) => fs.writeFileSync(path.join(dir, f), JSON.stringify(x));
      if (p === 'claude') { w('.credentials.json', { claudeAiOauth: { accessToken: 'x', refreshToken: 'r', expiresAt: Date.now() + 3600e3, refreshTokenExpiresAt: Date.now() + 28 * 864e5 } }); w('.claude.json', { oauthAccount: { accountUuid: process.env.AI_SWITCH_FAKE_UUID || 'fake-new', emailAddress: process.env.AI_SWITCH_FAKE_LOGIN, planDisplayName: 'Pro' } }); }
    }, 1500);
  }
  return { id, manual: false };
});
// Kiểm tra thật bằng một prompt "hi" (chỉ khi người dùng bấm). Trả { state, reason, at }, không bao giờ trả token hay nội dung trả lời.
handle('health-check', async (p, name) => { const r = await core.healthCheck(checkP(p), name); log.info('health-check', { p, state: r.state, reason: r.reason }); return r; });
handle('login-status', (p, id) => core.pendingStatus(checkP(p), id));
handle('login-save', (p, id, name, relogin) => { const r = core.pendingSave(checkP(p), id, name, !!relogin); log.info('login-save', { p, relogin: !!relogin }); return r; });
handle('login-cancel', (p, id) => { core.pendingCancel(checkP(p), id); return true; });

handle('ui-export', async lang => {
  const bundle = ui.exportBundle();
  const r = await dialog.showSaveDialog(win, { title: L(lang).saveTitle, defaultPath: path.join(os.homedir(), 'Desktop', 'claude-ui.json'), filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { cancelled: true };
  fs.writeFileSync(r.filePath, JSON.stringify(bundle, null, 2));
  return { cancelled: false, file: r.filePath, count: Object.keys(bundle.files).length };
});

// Nhập giao diện gồm hai bước: chọn file (hộp chọn file của hệ điều hành) rồi xác nhận trong ứng dụng.
let pendingImport = null;
handle('ui-import-pick', async lang => {
  const r = await dialog.showOpenDialog(win, { title: L(lang).openTitle, properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return { cancelled: true };
  if (fs.statSync(r.filePaths[0]).size > 2 * 1024 * 1024) throw fail('tooBig', 'File quá lớn');
  const bundle = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  const plan = ui.plan(bundle);
  pendingImport = { id: require('crypto').randomBytes(6).toString('hex'), bundle };
  return { cancelled: false, id: pendingImport.id, files: plan.files, theme: plan.theme };
});
handle('ui-import-apply', (id, setStatusLine) => {
  if (!pendingImport || pendingImport.id !== id) throw fail('badSession', 'Mã phiên đăng nhập không hợp lệ');
  const b = pendingImport.bundle; pendingImport = null;
  return ui.importBundle(b, { setStatusLine: !!setStatusLine });
});

function createWindow() {
  win = new BrowserWindow({
    width: +process.env.AI_SWITCH_W || 1000, height: +process.env.AI_SWITCH_H || 700, minWidth: 420, minHeight: 480, title: 'AI Switch', show: false, backgroundColor: '#12141a', icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Chế độ kiểm thử: chụp màn hình rồi thoát (AI_SWITCH_SHOT=<file>).
  if (process.env.AI_SWITCH_SHOT) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      try {
        if (process.env.AI_SWITCH_EVAL) { const res = await win.webContents.executeJavaScript(process.env.AI_SWITCH_EVAL); if (typeof res === 'string') fs.writeFileSync(process.env.AI_SWITCH_SHOT + '.txt', res); await new Promise(r => setTimeout(r, 700)); }
        let img, last;
        for (let i = 0; i < 6 && !img; i++) { try { win.webContents.invalidate(); await new Promise(r => setTimeout(r, 350)); img = await win.webContents.capturePage(); if (img.isEmpty()) { last = 'ảnh rỗng'; img = null; await new Promise(r => setTimeout(r, 500)); } } catch (e) { last = String(e); await new Promise(r => setTimeout(r, 500)); } }
        if (img) fs.writeFileSync(process.env.AI_SWITCH_SHOT, img.toPNG()); else fs.writeFileSync(process.env.AI_SWITCH_SHOT + '.err', 'capturePage: ' + last);
      } catch (e) { fs.writeFileSync(process.env.AI_SWITCH_SHOT + '.err', String((e && e.stack) || e)); } finally { app.quit(); }
    }, 1500));
  }
}

if (process.env.AI_SWITCH_SHOT) app.disableHardwareAcceleration();   // chụp ảnh ổn định hơn khi kiểm thử
let primary = true;
if (!process.env.AI_SWITCH_SHOT) {   // các lần chụp ảnh kiểm thử có thể chạy song song
  primary = app.requestSingleInstanceLock();
  if (!primary) app.quit();
  else app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
}
app.whenReady().then(() => {
  if (!primary) return;
  try { core.pendingSweep(); } catch {}
  if (process.env.AI_SWITCH_THEME) nativeTheme.themeSource = process.env.AI_SWITCH_THEME;   // chỉ để kiểm thử
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
