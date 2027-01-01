'use strict';
const { app, BrowserWindow, ipcMain, dialog, session, nativeTheme, clipboard, shell, Tray, Menu, Notification, nativeImage } = require('electron');
const { stripTestEnv } = require('./hooks');
const strippedHooks = stripTestEnv(process.env, app.isPackaged);   // phải chạy trước khi nạp core.js (đọc AI_SWITCH_* khi khởi tạo)
// Chạy như hook của Claude Code ("<ứng dụng> hook sync|flag"): không mở cửa sổ, xử lý xong thì thoát.
{
  const i = process.argv.indexOf('hook');
  if (app.isPackaged && i > 0 && ['sync', 'flag'].includes(process.argv[i + 1])) { process.argv = [process.argv[0], __filename, 'hook', process.argv[i + 1]]; require('./bin/aisw.js'); return; }
  const k = process.argv.indexOf('statusline');
  if (app.isPackaged && k > 0) { process.argv = [process.argv[0], __filename, ...process.argv.slice(k)]; require('./bin/aisw.js'); return; }
}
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
const { loadPolicy, policyPath } = require('./policy');
const { checkUpdate, safeReleaseUrl } = require('./update');
const { dueReminders, detectCswitchHook } = require('./watch');
const { makeRemote, isAllowedLoginUrl } = require('./remote-login');

const HOME = process.env.AI_SWITCH_HOME || os.homedir();
// Móc kiểm thử (bị gỡ khỏi bản đóng gói, xem hooks.js): thay hộp chọn file/thư mục của hệ điều hành bằng đường dẫn cho sẵn, ghi lại liên kết đáng lẽ mở trình duyệt.
let TD = null; try { if (process.env.AI_SWITCH_TEST_DIALOGS) TD = JSON.parse(process.env.AI_SWITCH_TEST_DIALOGS); } catch { /* bỏ qua */ }   // AI_SWITCH_HOME chỉ dùng để kiểm thử
function openExternal(u) { if (process.env.AI_SWITCH_TEST_OPENED) { fs.appendFileSync(process.env.AI_SWITCH_TEST_OPENED, String(u) + '\n'); return; } shell.openExternal(u); }
const MSG = {
  vi: { cancel: 'Huỷ', del: 'Xoá', pickDir: 'Chọn thư mục làm việc', tray: { open: 'Mở AI Switch', quit: 'Thoát', none: '(chưa lưu tài khoản)' }, due: (n, list) => `${n} tài khoản cần chú ý: ${list}`, expired: 'hết hạn', daysLeft: d => `còn ${d} ngày`, delMsg: n => `Xoá profile '${n}'?`, dedupe: 'Dọn bản trùng', dedupeMsg: n => `Xoá ${n} bản lưu trùng?`, dedupeLine: (e, k, r) => `${e}: giữ '${k}', xoá ${r}`, delDetail: 'Chỉ xoá bản lưu của công cụ này. Tài khoản trên máy và trên dịch vụ không bị ảnh hưởng.', saveTitle: 'Lưu cấu hình giao diện', openTitle: 'Chọn file cấu hình giao diện', imp: 'Nhập', setSl: 'Đặt cả status line nếu chưa có', impMsg: (n, th) => `Ghi ${n} file vào thư mục .claude${th ? ' và đặt theme ' + th : ''}?`, impDetail: 'File cũ sẽ được sao lưu với đuôi .bak-<thời gian>.' },
  en: { cancel: 'Cancel', del: 'Delete', pickDir: 'Choose a working folder', tray: { open: 'Open AI Switch', quit: 'Quit', none: '(no saved accounts)' }, due: (n, list) => `${n} account(s) need attention: ${list}`, expired: 'expired', daysLeft: d => `${d} day(s) left`, delMsg: n => `Delete profile '${n}'?`, dedupe: 'Remove duplicates', dedupeMsg: n => `Delete ${n} duplicate saved copies?`, dedupeLine: (e, k, r) => `${e}: keep '${k}', delete ${r}`, delDetail: "This only deletes this tool's saved copy. The account on this computer and on the service is not affected.", saveTitle: 'Save appearance settings', openTitle: 'Choose an appearance settings file', imp: 'Import', setSl: 'Also set the status line if none exists', impMsg: (n, th) => `Write ${n} files into the .claude folder${th ? ' and set the theme to ' + th : ''}?`, impDetail: 'Old files are backed up with a .bak-<time> suffix.' },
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
// Quy tắc công ty (tuỳ chọn): file do quản trị viên đặt, xem policy.js.
const policyInfo = loadPolicy(policyPath(process.platform, process.env));
const policy = policyInfo.policy;
log.info('chính sách', { source: policyInfo.source, problems: policyInfo.problems, disableProviders: policy.disableProviders });
const ENABLED = PROVIDERS.filter(id => !policy.disableProviders.includes(id));
const checkP = p => { if (!ENABLED.includes(p)) throw fail('badProvider', 'Nhà cung cấp không hợp lệ'); return p; };

// Cài đặt của ứng dụng (không phải của tài khoản): bật báo bản mới, chạy nền ở khay, thông báo hết hạn, ngôn ngữ cho khay.
const settingsFile = path.join(app.getPath('userData'), 'settings.json');
const SETTING_KEYS = { updateCheck: 'boolean', tray: 'boolean', notify: 'boolean', lang: ['vi', 'en'] };
let settings = { updateCheck: false, tray: false, notify: true, lang: 'vi' };
try { const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); for (const [k, ty] of Object.entries(SETTING_KEYS)) if (k in s && (ty === 'boolean' ? typeof s[k] === 'boolean' : ty.includes(s[k]))) settings[k] = s[k]; } catch { /* chưa có */ }
function saveSettings() { try { fs.mkdirSync(path.dirname(settingsFile), { recursive: true }); fs.writeFileSync(settingsFile, JSON.stringify(settings)); } catch (e) { log.warn('không ghi được cài đặt', { message: e.message }); } }

// Mọi lỗi trả về dạng { ok:false, error } để giao diện hiện thông báo, không văng ra ngoài.
const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => {
  try { const data = await fn(...a); if (tray && /^(save|use|sync|rename|remove|dedupe|login-save|trash-restore|meta-set)$/.test(ch)) setTimeout(rebuildTray, 0); return { ok: true, data }; } catch (e) { log.warn('ipc ' + ch + ' lỗi', { code: e.code, message: e.message }); return { ok: false, error: e.message || String(e), code: e.code, params: e.params }; }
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

handle('providers', () => ENABLED.map(id => ({ id, label: core.providers[id].label, parallel: !!core.providers[id].sideEnv, check: !!core.providers[id].check, managed: !!core.providers[id].managed })));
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
handle('overview', async p => { checkP(p); if (core.providers[p].managed) await core.refreshAll(); return { current: core.current(p), profiles: core.list(p), claudeRunning: p === 'claude' && await claudeRunning() }; });
// Tách khỏi overview: đọc phiên bản CLI có thể chậm hoặc treo (tối đa 5 giây), không được làm danh sách tài khoản hiện chậm theo.
handle('cli-info', p => cliInfo(checkP(p)));
handle('app-info', () => ({ version: app.getVersion(), packaged: app.isPackaged }));
// Báo cáo chẩn đoán: số lượng và trạng thái, không bao giờ chứa token; email và thư mục người dùng bị che.
async function makeDiagnostics() {
  const clis = {}; for (const id of ENABLED) { const c = await cliInfo(id); clis[id] = { version: c.version, state: c.state }; }
  const providers = ENABLED.map(id => summarize(id, core.list(id), core.current(id)));
  return buildReport({ app: { version: app.getVersion(), packaged: app.isPackaged, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, platform: process.platform, arch: process.arch, osVersion: os.release(), locale: app.getLocale() }, clis, providers, logTail: log.tail(80) }, HOME);
}
handle('diagnostics', makeDiagnostics);
handle('copy-text', text => { clipboard.writeText(redact(String(text).slice(0, 200000), HOME)); return true; });
handle('save-text', async (text, lang) => {
  const r = TD && TD.saveText ? { canceled: false, filePath: TD.saveText } : await dialog.showSaveDialog(win, { title: L(lang).saveTitle, defaultPath: path.join(os.homedir(), 'Desktop', 'ai-switch-diagnostics.txt'), filters: [{ name: 'Text', extensions: ['txt'] }] });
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
function openTerminal(prov, argv, extraEnv, cwd) {
  if (process.env.AI_SWITCH_NO_TERMINAL) return;   // chỉ để kiểm thử
  const win = process.platform === 'win32';
  const spec = H.terminalSpawn(process.platform, prov.label, argv, win ? { ...process.env, ...extraEnv } : extraEnv, cwd || HOME);
  if (!spec) throw fail('noTerminal', 'Mở terminal tự động mới hỗ trợ Windows và macOS');
  spawn(spec.file, spec.args, spec.options).unref();
}

// dir: thư mục người dùng vừa chọn cho lần này; nếu không có thì dùng thư mục mặc định của tài khoản; nếu không có nữa thì thư mục người dùng.
function launchDir(p, name, dir) {
  const d = dir || (core.list(p).find(x => x.name === name) || {}).dir || '';
  if (!d) return HOME;
  let ok = false; try { ok = path.isAbsolute(d) && fs.statSync(d).isDirectory(); } catch { /* không còn */ }
  if (!ok) throw fail('badDir', 'Thư mục không tồn tại hoặc không phải đường dẫn đầy đủ', {});
  return d;
}
handle('launch', (p, name, parallel, dir) => {
  checkP(p); core.checkName(name);
  const prov = core.providers[p];
  const cwd = launchDir(p, name, typeof dir === 'string' ? dir : '');
  const env = { ...process.env };
  if (parallel || prov.managed) {
    if (!prov.sideEnv) throw fail('noParallel', prov.label + ' chưa hỗ trợ chạy song song', { label: prov.label });
    env[prov.sideEnv] = core.side(p, name);
  } else {
    core.use(p, name);
  }
  openTerminal(prov, [prov.bin], env, cwd);
  return { launched: true };
});
handle('pick-folder', async lang => {
  const r = TD && TD.folder ? { canceled: false, filePaths: [TD.folder] } : await dialog.showOpenDialog(win, { title: L(lang).pickDir, properties: ['openDirectory'] });
  return r.canceled || !r.filePaths[0] ? { cancelled: true } : { cancelled: false, dir: r.filePaths[0] };
});
handle('meta-set', (p, name, patch) => core.setAppMeta(checkP(p), name, patch && typeof patch === 'object' ? patch : {}));
handle('trash-list', p => core.trashList(checkP(p)));
handle('trash-restore', (p, id) => core.trashRestore(checkP(p), id));

// ---- Dành cho người dùng nhóm: quy tắc công ty, cài đặt, báo bản mới, xung đột cswitch, báo lỗi ----
handle('limit-set', (p, name, on) => { checkP(p); core.checkName(name); if (on) core.markLimited(p, name); else core.limitsClear(p, name); return true; });
// Hook của Claude Code (settings.json). Bản đã đóng gói: chính file chạy của ứng dụng xử lý "hook sync|flag" không cần cửa sổ; bản dev: node + bin/aisw.js.
const hookExe = () => app.isPackaged ? app.getPath('exe') : `node ${JSON.stringify(path.join(__dirname, 'bin', 'aisw.js'))}`;
handle('auto-status', () => core.hookStatus());
handle('auto-hook', on => on ? core.hookInstall(hookExe()) : core.hookUninstall());
// Số liệu nhẹ cho cập nhật trực tiếp và bảng ở khay: chỉ đọc file trên máy.
handle('quick', () => ({ live: core.liveStatus().installed, noCheck: !!policy.disableHealthCheck, providers: ENABLED.map(id => ({ id, label: core.providers[id].label, managed: !!core.providers[id].managed, profiles: core.list(id) })) }));
handle('live-status', () => core.liveStatus());
handle('live-set', on => on ? core.liveInstall(hookExe()) : core.liveUninstall());
handle('open-main', (p, name) => { showWindow(); if (p && name && win) win.webContents.send('relogin', [String(p), String(name)]); return true; });
handle('panel-close', () => true); handle('panel-size', () => true); handle('panel-busy', () => true);   // bảng ở khay chỉ có ở bản Tauri
handle('policy', () => ({ ...policy, problems: policyInfo.problems.length }));
handle('settings-get', () => settings);
handle('settings-set', patch => {
  for (const [k, v] of Object.entries(patch && typeof patch === 'object' ? patch : {})) {
    const ty = SETTING_KEYS[k]; if (!ty) continue;
    if (ty === 'boolean' ? typeof v === 'boolean' : ty.includes(v)) settings[k] = v;
  }
  saveSettings(); syncTray(); if (settings.notify) setTimeout(runReminders, 1000);
  return settings;
});
handle('update-check', async () => {
  if (policy.disableUpdateCheck || !settings.updateCheck) return { state: 'off' };
  if (process.env.AI_SWITCH_TEST_RELEASES) return checkUpdate({ current: app.getVersion(), fetchFn: async () => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(process.env.AI_SWITCH_TEST_RELEASES, 'utf8')) }) });   // chỉ để kiểm thử
  return checkUpdate({ current: app.getVersion() });
});
handle('open-release', url => { openExternal(safeReleaseUrl(url)); return true; });
handle('env-check', () => {
  let text = ''; try { text = fs.readFileSync(path.join(HOME, '.claude', 'settings.json'), 'utf8'); } catch { /* chưa có */ }
  return { cswitchHook: detectCswitchHook(text) };
});
// Báo lỗi: chép báo cáo chẩn đoán (đã che) vào bộ nhớ tạm rồi mở trang tạo issue; người dùng tự dán và đọc lại trước khi gửi.
handle('report-issue', async () => {
  if (policy.disableIssueButton) throw fail('policyOff', 'Quản trị viên đã tắt tính năng này.', {});
  clipboard.writeText(redact(String(await makeDiagnostics()).slice(0, 200000), HOME));
  const title = encodeURIComponent('AI Switch ' + app.getVersion() + ': ');
  const body = encodeURIComponent('Mô tả lỗi / What happened:\n\n\n---\nDán báo cáo chẩn đoán ở đây (Ctrl+V / Cmd+V). Hãy đọc lại trước khi gửi.\nPaste the diagnostics report here and review it before submitting.\n');
  openExternal(`https://github.com/OneXApis/onex-tools/issues/new?title=${title}&body=${body}`);
  return true;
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
handle('health-check', async (p, name) => { if (policy.disableHealthCheck) throw fail('policyOff', 'Quản trị viên đã tắt tính năng này.', {}); const r = await core.healthCheck(checkP(p), name); log.info('health-check', { p, state: r.state, reason: r.reason }); return r; });
handle('login-status', (p, id) => core.pendingStatus(checkP(p), id));
handle('login-save', (p, id, name, relogin) => { const r = core.pendingSave(checkP(p), id, name, !!relogin); log.info('login-save', { p, relogin: !!relogin }); return r; });
handle('login-cancel', (p, id) => { remote.cancel(id); core.pendingCancel(checkP(p), id); return true; });
// Đăng nhập hộ: chủ tài khoản mở liên kết ở nơi khác rồi gửi lại mã. Liên kết và mã không bao giờ ghi nhật ký.
// AI_SWITCH_REMOTE_FAKE (chỉ để kiểm thử, bị gỡ trong bản đóng gói): chạy một CLI giả thay cho claude.
const remote = makeRemote(process.env.AI_SWITCH_REMOTE_FAKE ? { core, launch: (_argv, { env }) => spawn(process.execPath, [process.env.AI_SWITCH_REMOTE_FAKE], { env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }) } : { core });
handle('login-remote-start', async (p, opts) => {
  if (policy.disableRemoteLogin) throw fail('policyOff', 'Quản trị viên đã tắt tính năng này.', {});
  const email = opts && typeof opts.email === 'string' ? opts.email.trim() : '';
  const r = await remote.start(checkP(p), { email }); log.info('login-remote-start', { p, relogin: !!email }); return r;
});
handle('login-remote-code', (p, id, code) => { checkP(p); const r = remote.code(id, code); log.info('login-remote-code', { p }); return r; });
handle('copy-link', url => { if (!isAllowedLoginUrl(url)) throw fail('noLink', 'Liên kết không hợp lệ.', {}); clipboard.writeText(String(url)); return true; });

handle('ui-export', async lang => {
  const bundle = ui.exportBundle();
  const r = TD && TD.exportTo ? { canceled: false, filePath: TD.exportTo } : await dialog.showSaveDialog(win, { title: L(lang).saveTitle, defaultPath: path.join(os.homedir(), 'Desktop', 'claude-ui.json'), filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { cancelled: true };
  fs.writeFileSync(r.filePath, JSON.stringify(bundle, null, 2));
  return { cancelled: false, file: r.filePath, count: Object.keys(bundle.files).length };
});

// Nhập giao diện gồm hai bước: chọn file (hộp chọn file của hệ điều hành) rồi xác nhận trong ứng dụng.
let pendingImport = null;
handle('ui-import-pick', async lang => {
  const r = TD && TD.importFrom ? { canceled: false, filePaths: [TD.importFrom] } : await dialog.showOpenDialog(win, { title: L(lang).openTitle, properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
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

// ---- Khay hệ thống: bấm một lần chọn tài khoản, không cần mở cửa sổ (tuỳ chọn, mặc định tắt) ----
let tray = null, quitting = false, trayTimer = null;
function showWindow() { if (!win) createWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }
function trayMenu() {
  const m = L(settings.lang), items = [{ label: m.tray.open, click: showWindow }, { type: 'separator' }];
  for (const id of ENABLED) {
    const prov = core.providers[id]; let list = []; try { list = core.list(id); } catch { /* chưa có */ }
    const sub = list.length ? list.map(x => ({
      label: (x.label ? x.label + ' · ' : '') + x.name + (x.email ? ' (' + x.email + ')' : '') + (x.usage ? ' · ' + Math.round(Math.max(...x.usage.windows.map(w => w.pct))) + '%' : '') + (x.health && x.health.state === 'relogin' ? ' ⚠' : ''),
      type: 'radio', checked: !!x.active, enabled: !(x.health && x.health.state === 'relogin'),
      click: () => { try { core.use(id, x.name); log.info('tray: đổi tài khoản', { p: id }); } catch (e) { log.warn('tray: lỗi', { code: e.code }); } rebuildTray(); if (win && win.isVisible()) win.webContents.send('refresh'); },
    })) : [{ label: m.tray.none, enabled: false }];
    items.push({ label: prov.label, submenu: sub });
  }
  items.push({ type: 'separator' }, { label: m.tray.quit, click: () => { quitting = true; app.quit(); } });
  return Menu.buildFromTemplate(items);
}
function rebuildTray() { if (tray) tray.setContextMenu(trayMenu()); }
function syncTray() {
  if (settings.tray && !tray && !process.env.AI_SWITCH_SHOT) {
    try {
      tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 }));
      tray.setToolTip('AI Switch'); tray.on('click', showWindow); rebuildTray();
      trayTimer = setInterval(rebuildTray, 60 * 1000);
    } catch (e) { log.warn('không tạo được khay', { message: e.message }); tray = null; }
  } else if (settings.tray && tray) rebuildTray();
  else if (!settings.tray && tray) { clearInterval(trayTimer); tray.destroy(); tray = null; if (win && !win.isVisible()) win.show(); }
}

// ---- Nhắc trước khi hết hạn đăng nhập (thông báo hệ điều hành, mỗi tài khoản tối đa một lần mỗi ngày) ----
const notifiedFile = path.join(app.getPath('userData'), 'notified.json');
function runReminders() {
  if (!settings.notify || process.env.AI_SWITCH_SHOT || !Notification.isSupported()) return;
  let notified = {}; try { notified = JSON.parse(fs.readFileSync(notifiedFile, 'utf8')); } catch { /* chưa có */ }
  const today = new Date().toISOString().slice(0, 10);
  const due = dueReminders(ENABLED.map(id => ({ provider: id, profiles: core.list(id) })), notified, today);
  if (!due.length) return;
  const m = L(settings.lang);
  const text = m.due(due.length, due.slice(0, 4).map(d => d.name + ' (' + (d.expired ? m.expired : m.daysLeft(d.days)) + ')').join(', ') + (due.length > 4 ? '…' : ''));
  const n = new Notification({ title: 'AI Switch', body: text }); n.on('click', showWindow); n.show();
  for (const d of due) notified[d.key] = today;
  const keep = {}; for (const [k, v] of Object.entries(notified)) if (v === today) keep[k] = v;   // chỉ giữ hôm nay
  try { fs.mkdirSync(path.dirname(notifiedFile), { recursive: true }); fs.writeFileSync(notifiedFile, JSON.stringify(keep)); } catch { /* không quan trọng */ }
  log.info('nhắc hết hạn', { n: due.length });
}

function createWindow() {
  win = new BrowserWindow({
    width: +process.env.AI_SWITCH_W || 1000, height: +process.env.AI_SWITCH_H || 700, minWidth: 320, minHeight: 400, title: 'AI Switch', show: false, backgroundColor: '#12141a', icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
  });
  win.setMenuBarVisibility(false);
  win.on('close', e => { if (settings.tray && tray && !quitting) { e.preventDefault(); win.hide(); } });
  win.on('closed', () => { win = null; });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', process.env.AI_SWITCH_PAGE === 'tray.html' ? 'tray.html' : 'index.html'));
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
  syncTray();
  setTimeout(runReminders, 5000); setInterval(runReminders, 6 * 3600 * 1000);
});
app.on('before-quit', () => { quitting = true; try { remote.killAll(); } catch { /* đang thoát */ } });
app.on('window-all-closed', () => { if (!(settings.tray && tray && !quitting)) app.quit(); });
