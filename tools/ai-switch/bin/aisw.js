#!/usr/bin/env node
'use strict';
// aisw: dòng lệnh của AI Switch. Dùng chung lõi (core.js) với ứng dụng giao diện và cùng kho profile
// (~/.claude-profiles, ~/.codex-profiles, ~/.gemini-profiles), nên hai bên thấy cùng một danh sách tài khoản.
// Không bao giờ in token; mọi dữ liệu in ra chỉ gồm tên, email, gói, hạn đăng nhập, trạng thái.
// Mã thoát: 0 ok, 1 lỗi chung, 2 sai cú pháp, 3 không tìm thấy, 4 cần đăng nhập lại, 5 đang bị dùng/bận.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { parseArgs } = require('util');
const { makeCore } = require('../core');
const { compatState } = require('../compat');
const { detectCswitchHook } = require('../watch');
const pkg = require('../package.json');

const HOME = process.env.AI_SWITCH_HOME || os.homedir();
const PROVIDERS = ['claude', 'codex', 'gemini'];
const EXIT = { ok: 0, error: 1, usage: 2, notFound: 3, relogin: 4, busy: 5 };
const CODE_EXIT = { noProfile: EXIT.notFound, badProvider: EXIT.usage, badName: EXIT.usage, exists: EXIT.error, inUse: EXIT.busy, checkBusy: EXIT.busy, gone: EXIT.notFound, macManaged: EXIT.usage };

const HELP = `aisw ${pkg.version}: chuyển nhanh tài khoản Claude Code, Codex, Gemini CLI

Cách dùng: aisw <lệnh> [tham số] [tuỳ chọn]

Lệnh
  list                 Danh sách tài khoản đã lưu (--names chỉ in tên, để gợi ý lệnh)
  current              Tài khoản đang dùng của máy
  use <tên>            Đổi tài khoản CHÍNH của máy sang <tên>
  run <tên> [-- ...]   Chạy CLI bằng <tên> trong thư mục cấu hình RIÊNG, không đổi tài khoản chính (khuyên dùng)
  save <tên>           Lưu tài khoản đang đăng nhập thành <tên>
  sync                 Lưu lại phiên mới nhất của tài khoản đang dùng (dùng được trong hook; --quiet im lặng)
  login                Đăng nhập tài khoản mới ngay trong terminal (hợp với máy chủ không có giao diện)
  rename <cũ> <mới>    Đổi tên profile
  rm <tên>             Xoá (vào thùng rác 30 phút, khôi phục được)
  trash                Liệt kê bản đã xoá;  restore <mã>  khôi phục
  claude [tên] [-- ...]  Chạy Claude Code có giám sát: hết limit thì tự chuyển tài khoản kế tiếp và nối lại (--continue)
  limits [--clear [tên]] Tài khoản đang trong thời gian chờ sau khi hết limit
  usage [tên] [--refresh] Mức đã dùng và giờ reset của từng tài khoản; --refresh hỏi lại máy chủ (Claude: một prompt "hi" mỗi tài khoản)
  live install|uninstall|status   Theo dõi trực tiếp Claude Code qua status line (không tốn prompt, giữ nguyên status line đang có)
  hook install|uninstall|status   Gắn/gỡ hook Claude Code (tự lưu token, báo hết limit); hook sync|flag do Claude Code gọi
  prune [--days N] [--yes]  Liệt kê profile lâu chưa đồng bộ, hỏi từng cái trước khi xoá
  health [tên|--all]   Kiểm tra thật bằng một prompt "hi" (chỉ Claude Code; gọi dịch vụ bằng token của tài khoản đó)
  doctor               Kiểm tra máy: phiên bản CLI, xung đột cswitch, lưu ý theo hệ điều hành
  completions <shell>  In mã gợi ý lệnh: bash | zsh | fish | powershell

Tuỳ chọn chung
  -p, --provider <p>   claude (mặc định) | codex | gemini
  --json               In JSON (lỗi cũng ở dạng JSON), dùng cho script
  -h, --help           Trợ giúp;   -v, --version  Phiên bản

Tuỳ chọn riêng
  run:    --dir <thư mục>   chạy ở thư mục này (mặc định: thư mục hiện tại)
  login:  --name <tên>      đặt tên profile (mặc định lấy từ email);  --email <email> điền sẵn trang đăng nhập
  hook install: --exe <lệnh>  lệnh chạy hook (mặc định: chính file này)
  limits: --clear [tên]  xoá cờ hết limit;  prune: --days <N> (mặc định 30), --yes xoá hết không hỏi
  health: --all             kiểm tra mọi tài khoản còn dùng được

Mã thoát: 0 ok, 1 lỗi chung, 2 sai cú pháp, 3 không tìm thấy, 4 cần đăng nhập lại, 5 đang bị dùng/bận
Ghi đè đường dẫn CLI: AI_SWITCH_CLAUDE_BIN / AI_SWITCH_CODEX_BIN / AI_SWITCH_GEMINI_BIN
Thư mục dữ liệu khác (để thử): AI_SWITCH_HOME`;

const core = makeCore(HOME);
let jsonMode = false;

function out(obj, text) { if (jsonMode) console.log(JSON.stringify(obj)); else if (text != null) console.log(text); }
function die(code, message, extra) {
  if (jsonMode) console.log(JSON.stringify({ ok: false, error: { code: extra || 'error', message } })); else console.error('Lỗi: ' + message);
  process.exit(code);
}
function usageErr(msg) { die(EXIT.usage, msg + '\nXem: aisw --help', 'usage'); }

// ---- tìm file chạy của CLI (tránh shell trên Windows khi có thể) ----
function envKey(p) { return 'AI_SWITCH_' + p.toUpperCase() + '_'; }
function resolveBin(p) {
  const ov = process.env[envKey(p) + 'BIN'];
  let base = []; try { if (process.env[envKey(p) + 'BASEARGS']) base = JSON.parse(process.env[envKey(p) + 'BASEARGS']); } catch { /* bỏ qua */ }
  const name = ov || core.providers[p].bin;
  if (path.isAbsolute(name) && fs.existsSync(name)) return { file: name, base };
  const exts = process.platform === 'win32' ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean) : [''];
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of (process.platform === 'win32' && !path.extname(name) ? exts : ['', ...exts])) {   // Windows: bỏ file không đuôi (script shell của npm không chạy được)
      const f = path.join(dir, name + ext);
      try { if (fs.statSync(f).isFile()) return { file: f, base }; } catch { /* không có */ }
    }
  }
  return null;
}
function spawnCli(p, args, { env, cwd, stdio = 'inherit' }) {
  const r = resolveBin(p);
  if (!r) die(EXIT.notFound, `Không tìm thấy lệnh '${core.providers[p].bin}' trong PATH. Hãy cài ${core.providers[p].label} trước.`, 'noCli');
  const all = [...r.base, ...args];
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(r.file)) {
    // .cmd cần cmd.exe: chỉ cho đối số an toàn (khuyên cài bản native để truyền đối số tuỳ ý)
    if (!all.every(a => /^[\w@.:=+\\/,-]+$/.test(a))) die(EXIT.usage, 'CLI này là .cmd nên chỉ nhận đối số đơn giản (chữ, số, _ . - : = + / \\ @). Hãy dùng bản cài native của CLI để truyền đối số tuỳ ý.', 'unsafeArg');
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', [`"${r.file}"`, ...all].join(' ')], { env, cwd, stdio, windowsVerbatimArguments: true });
  }
  return spawn(r.file, all, { env, cwd, stdio });
}
const waitExit = c => new Promise(res => { c.on('error', () => res(EXIT.error)); c.on('close', (code, sig) => res(code == null ? (sig ? 128 : EXIT.error) : code)); });

// ---- hiển thị ----
function view(e) {
  const h = e.health || {};
  return { name: e.name, label: e.label || '', email: e.email || '', plan: e.plan || '', active: !!e.active, state: h.state || 'ok', reason: h.reason || '', daysLeft: h.days == null ? null : h.days, pinned: !!e.pinned, lastUsed: e.lastUsed || null, dir: e.dir || '', limited: e.limited != null, usage: e.usage || null, useFirst: !!e.useFirst };
}
const WIN_TXT = { five_hour: '5 giờ', seven_day: 'tuần' };
const winName = k => WIN_TXT[k] || k.replace(/^seven_day_/, 'tuần ').replace(/^min_(\d+)$/, '$1 phút');
const pad2 = n => String(n).padStart(2, '0');
const when = t => { const d = new Date(t * 1000); return `${pad2(d.getHours())}:${pad2(d.getMinutes())} ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`; };
// Dự báo chỉ làm tròn tới giờ vì là ước lượng.
const around = t => { const d = new Date(Math.round(t / 3600) * 3600000); return `khoảng ${d.getHours()} giờ ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`; };
const winText = w => w.reset ? `${winName(w.key)}: 0% (đã reset lúc ${when(w.resetsAt)}, chưa có số mới)` : `${winName(w.key)}: ${w.pct}% (reset ${when(w.resetsAt)}, số liệu lúc ${when(w.at)})${!w.forecast ? '' : w.forecast.hitAt ? `, nhịp này thì hết ${around(w.forecast.hitAt)}` : ', đủ dùng tới lúc reset'}`;
const usageShort = u => u ? u.windows.map(w => `${winName(w.key)} ${w.pct}%`).join(', ') : '';
const STATE_TXT = { ok: 'ok', check: 'chú ý', relogin: 'CẦN ĐĂNG NHẬP LẠI' };
function table(rows) {
  if (!rows.length) return '(chưa có tài khoản nào được lưu)';
  const cols = ['', 'TÊN', 'EMAIL', 'GÓI', 'TRẠNG THÁI', 'HẠN', 'ĐÃ DÙNG'];
  const data = rows.map(r => [r.active ? '*' : (r.pinned ? '+' : ' '), r.name + (r.label ? ` (${r.label})` : ''), r.email, r.plan, (STATE_TXT[r.state] || r.state) + (r.limited ? ' [hết limit]' : r.useFirst ? ' [nên dùng trước]' : ''), r.daysLeft == null ? '' : r.daysLeft + ' ngày', usageShort(r.usage)]);
  const w = cols.map((c, i) => Math.max(c.length, ...data.map(d => String(d[i]).length)));
  const line = d => d.map((x, i) => String(x).padEnd(w[i])).join('  ').trimEnd();
  return [line(cols), ...data.map(line), '', '* đang dùng   + đã ghim'].join('\n');
}

// ---- lệnh ----
async function cmdList(p, o) {
  if (core.providers[p].managed) await core.refreshAll();
  const rows = core.list(p).map(view).sort((a, b) => (b.active - a.active) || (b.pinned - a.pinned) || a.name.localeCompare(b.name));
  if (o.names) { console.log(rows.map(r => r.name).join('\n')); return; }
  out({ ok: true, provider: p, current: core.current(p), accounts: rows }, table(rows));
}
function cmdCurrent(p) {
  const c = core.current(p);
  if (!c) return out({ ok: true, provider: p, current: null }, `Chưa đăng nhập ${core.providers[p].label} trên máy này.`);
  out({ ok: true, provider: p, current: { email: c.email, plan: c.plan, profile: core.activeProfile(p) } }, `${c.email}${c.plan ? ' (' + c.plan + ')' : ''}${core.activeProfile(p) ? ' = profile ' + core.activeProfile(p) : ' (chưa lưu thành profile)'}`);
}
function cmdUse(p, name) { const c = core.use(p, name); out({ ok: true, provider: p, profile: name, current: c && { email: c.email } }, `Đã chuyển sang '${name}'${c && c.email ? ' (' + c.email + ')' : ''}. Tài khoản chính của máy đã đổi; các phiên CLI đang mở nên khởi động lại.`); }
async function cmdRun(p, name, rest, o) {
  const prov = core.providers[p];
  const dirMeta = (core.list(p).find(x => x.name === name) || {}).dir;
  let cwd = o.dir || dirMeta || process.cwd();
  try { if (!fs.statSync(cwd).isDirectory()) throw 0; } catch { die(EXIT.usage, `Thư mục không tồn tại: ${cwd}`, 'badDir'); }
  const side = core.side(p, name);   // thư mục cấu hình riêng: không đụng tài khoản chính
  const env = { ...process.env, [prov.sideEnv]: side };
  const code = await waitExit(spawnCli(p, rest, { env, cwd }));
  try { core.syncFromSide(p, name); } catch { /* token xoay được chép ngược ở lần liệt kê sau */ }
  process.exit(code);
}
function cmdSave(p, name) { core.save(p, name); out({ ok: true, provider: p, profile: name }, `Đã lưu thành '${name}'.`); }
function cmdSync(p, o) {
  try { const r = core.sync(p); out({ ok: true, provider: p, action: r.action, profile: r.name || null }, o.quiet ? null : (r.action === 'skipped' ? 'Chưa đăng nhập, không có gì để lưu.' : `Đã ${r.action === 'created' ? 'tạo' : 'cập nhật'} profile '${r.name}'.`)); }
  catch (e) { if (o.quiet) return; throw e; }
}
async function cmdLogin(p, o) {
  const prov = core.providers[p];
  if (!prov.sideEnv) die(EXIT.usage, `${prov.label} chưa hỗ trợ đăng nhập riêng trong aisw. Hãy đăng nhập bằng CLI rồi chạy: aisw sync -p ${p}`, 'noOwnLogin');
  const { id, dir } = core.pendingStart(p);
  try {
    const argv = core.loginCommand(p, { email: o.email || '' });
    const env = { ...process.env, [prov.sideEnv]: dir };
    for (const k of Object.keys(env)) if (/^(ANTHROPIC_|CLAUDE_CODE_OAUTH)/.test(k)) delete env[k];
    if (!jsonMode) console.error(`Đăng nhập ${prov.label}: làm theo hướng dẫn trong terminal (tài khoản này được lưu riêng, không đổi tài khoản chính).`);
    const code = await waitExit(spawnCli(p, argv.slice(1), { env, cwd: process.cwd(), stdio: jsonMode ? ['inherit', 'ignore', 'inherit'] : 'inherit' }));
    const st = await core.pendingStatus(p, id);
    if (!st) die(EXIT.error, code === 0 ? 'Chưa thấy đăng nhập mới.' : `Đăng nhập chưa hoàn tất (CLI thoát với mã ${code}).`, 'noNewLogin');
    const name = o.name || core.nameFor(p, st.email);
    const r = await core.pendingSave(p, id, name);
    out({ ok: true, provider: p, profile: r.name, email: r.email }, `Đã lưu '${r.name}' (${r.email}).`);
  } finally { try { core.pendingCancel(p, id); } catch { /* đã dọn */ } }
}
function cmdRename(p, a, b) { core.rename(p, a, b); out({ ok: true, provider: p, from: a, to: b }, `Đã đổi tên '${a}' thành '${b}'.`); }
function cmdRm(p, name) {
  core.remove(p, name);
  const t = core.trashList(p).find(x => x.name === name);
  out({ ok: true, provider: p, profile: name, trashId: t ? t.id : null }, `Đã xoá '${name}'. Khôi phục trong 30 phút: aisw restore ${t ? t.id : '<mã>'} -p ${p}`);
}
function cmdTrash(p) {
  const rows = core.trashList(p).map(x => ({ id: x.id, name: x.name, email: x.email, deletedAt: x.at, expiresAt: x.expiresAt }));
  out({ ok: true, provider: p, trash: rows }, rows.length ? rows.map(r => `${r.id}  ${r.name}  ${r.email}`).join('\n') : '(thùng rác trống)');
}
function cmdRestore(p, id) { const r = core.trashRestore(p, id); out({ ok: true, provider: p, profile: r.name }, `Đã khôi phục '${r.name}'.`); }
async function cmdHealth(p, name, o) {
  if (p !== 'claude') die(EXIT.usage, 'Kiểm tra thật hiện chỉ hỗ trợ Claude Code.', 'noCheck');
  const targets = o.all ? core.list(p).filter(x => !(x.health && x.health.state === 'relogin' && x.health.reason !== 'rejected')).map(x => x.name) : [name || core.activeProfile(p)];
  if (!targets[0]) usageErr('Cần tên tài khoản hoặc --all (hiện không có tài khoản nào đang dùng).');
  const results = []; let worst = EXIT.ok;
  for (const n of targets) {
    const r = await core.healthCheck(p, n);
    results.push({ name: n, state: r.state, reason: r.reason });
    if (r.state === 'relogin') worst = EXIT.relogin; else if (r.state !== 'ok' && r.state !== 'limited' && worst === EXIT.ok) worst = EXIT.error;
    if (!jsonMode) console.log(`${n}: ${{ ok: 'dùng được', limited: 'dùng được nhưng đang hết hạn mức', relogin: 'CẦN ĐĂNG NHẬP LẠI', unknown: 'chưa xác định (' + r.reason + ')' }[r.state] || r.state}`);
  }
  if (jsonMode) out({ ok: worst === EXIT.ok, provider: p, results });
  process.exit(worst);
}
// Phiên bản CLI: chạy "<cli> --version". File .cmd/.bat trên Windows phải đi qua cmd.exe (Node không chạy trực tiếp), đối số cố định nên an toàn.
function versionOf(r) {
  try {
    const win = process.platform === 'win32' && /\.(cmd|bat)$/i.test(r.file);
    const out = win ? execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${r.file}" --version`], { encoding: 'utf8', timeout: 8000, windowsHide: true, windowsVerbatimArguments: true })
      : execFileSync(r.file, [...r.base, '--version'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    return out.trim().split('\n')[0].trim() || null;
  } catch { return null; }
}
function cmdDoctor() {
  const items = [];
  for (const p of PROVIDERS) {
    const r = resolveBin(p); let version = null;
    if (r) version = versionOf(r);
    const cs = r ? compatState(p, version || '', true) : null;
    items.push({ provider: p, installed: !!r, version, compat: cs ? cs.state : 'missing', accounts: core.list(p).length });
  }
  let hook = { conflict: false }; try { hook = detectCswitchHook(fs.readFileSync(path.join(HOME, '.claude', 'settings.json'), 'utf8')); } catch { /* chưa có */ }
  const notes = [];
  if (hook.conflict) notes.push(`Có hook cswitch trong settings.json (${hook.events.join(', ')}): cswitch và aisw cùng ghi kho profile, hãy dùng một trong hai.`);
  if (process.platform === 'darwin') notes.push('macOS (thử nghiệm): mỗi tài khoản Claude là một thư mục cấu hình riêng, CLI tự lưu token trong Keychain; "aisw use/save/sync" không dùng cho Claude, hãy dùng "aisw login" và "aisw run". Chưa kiểm chứng trên máy Mac thật.');
  out({ ok: true, platform: process.platform, node: process.version, home: HOME, providers: items, cswitchHook: hook, notes },
    ['aisw ' + pkg.version + ' | node ' + process.version + ' | ' + process.platform, ...items.map(i => `${i.provider.padEnd(7)} ${i.installed ? ('đã cài ' + (i.version || '(không đọc được phiên bản)') + ' [' + i.compat + ']') : 'CHƯA CÀI'}; ${i.accounts} tài khoản đã lưu`), ...notes.map(n => '! ' + n)].join('\n'));
}

// ---- failover: chạy Claude Code có giám sát ----
const killTree = c => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true }); else c.kill('SIGTERM'); } catch { /* đã thoát */ } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function cmdClaude(name, rest) {
  const prov = core.providers.claude, managed = !!prov.managed;
  let cur = name || core.activeProfile('claude');
  if (!cur) die(EXIT.usage, 'Chưa biết dùng tài khoản nào: gõ "aisw claude <tên>" (xem: aisw list).', 'usage');
  const tried = []; let args = rest; const wait = +process.env.AISW_FAILOVER_WAIT_MS >= 0 && process.env.AISW_FAILOVER_WAIT_MS !== undefined ? +process.env.AISW_FAILOVER_WAIT_MS : 3000;
  const launch = n => managed ? { env: { CLAUDE_CONFIG_DIR: core.side('claude', n) } } : (core.use('claude', n), { env: {} });
  let first = true;
  for (;;) {
    const flag = path.join(os.tmpdir(), `aisw-limit-${process.pid}.flag`); try { fs.unlinkSync(flag); } catch { /* chưa có */ }
    const l = first && !name && !managed ? { env: {} } : launch(cur); first = false;
    const child = spawnCli('claude', args, { env: { ...process.env, ...l.env, AISW_FLAG: flag }, cwd: process.cwd() });
    let killing = false;
    const timer = setInterval(() => { if (!killing && fs.existsSync(flag)) { killing = true; setTimeout(() => killTree(child), wait); } }, 250);
    const code = await waitExit(child); clearInterval(timer);
    if (!managed) { try { core.sync('claude'); } catch { /* chưa đăng nhập */ } } else { try { core.syncFromSide('claude', cur); } catch { /* bỏ qua */ } }
    if (!fs.existsSync(flag)) process.exit(code);
    try { fs.unlinkSync(flag); } catch { /* đã xoá */ }
    tried.push(cur); core.markLimited('claude', cur);
    const next = core.nextAccount('claude', tried);
    if (!next) {
      const rows = core.limitsList('claude').map(r => `${r.name} (hết limit ${r.minutes} phút trước)`).join(', ');
      console.error(`\nTất cả tài khoản đã lưu đều đang hết limit: ${rows}. Đợi limit reset rồi chạy lại (chờ tối đa ${core.cooldownMin()} phút trước khi tự thử lại; đổi bằng AISW_COOLDOWN_MIN).`);
      process.exit(EXIT.busy);
    }
    console.error(`\nHết limit ở '${cur}'. Chuyển sang '${next}'${managed ? '' : ' và nối lại cuộc trò chuyện'}...`);
    cur = next;
    if (!/^(--continue|-c|--resume|-r)$/.test(args.join(' ')) && !args.some(a => /^(--continue|-c|--resume|-r)$/.test(a))) args = ['--continue', ...args];
  }
}
async function cmdUsage(p, name, o) {
  if (core.providers[p].managed) await core.refreshAll();
  if (name && !core.list(p).some(x => x.name === name)) die(EXIT.notFound, `Không có profile '${name}'`, 'noProfile');
  if (o.refresh) {
    if (p !== 'claude') die(EXIT.usage, 'Chỉ Claude Code cần --refresh; Codex tự ghi mức đã dùng khi chạy.', 'noCheck');
    for (const x of core.list(p)) if ((!name || x.name === name) && !(x.health && x.health.state === 'relogin' && x.health.reason !== 'rejected')) { try { await core.healthCheck(p, x.name); } catch (e) { if (!jsonMode) console.error(`${x.name}: ${e.message}`); } }
  }
  const rows = core.list(p).filter(x => !name || x.name === name).map(x => ({ name: x.name, email: x.email || '', active: !!x.active, limited: x.limited != null, useFirst: !!x.useFirst, usage: x.usage || null }));
  const txt = rows.map(r => `${r.active ? '*' : ' '} ${r.name}${r.limited ? ' [hết limit]' : ''}${r.useFirst ? ' [nên dùng trước]' : ''}\n` + (r.usage ? r.usage.windows.map(w => '    ' + winText(w)).join('\n') : '    chưa có số liệu')).join('\n');
  out({ ok: true, provider: p, accounts: rows }, rows.length ? txt : '(chưa có tài khoản nào được lưu)');
}
function cmdLive(sub, o) {
  if (sub === 'install') { const st = core.liveInstall(hookExe(o)); return out({ ok: true, live: st }, `Đã bật theo dõi trực tiếp trong ${st.file}. Status line đang có vẫn chạy như cũ; bản trước lưu ở settings.json.aisw.bak.`); }
  if (sub === 'uninstall') { const st = core.liveUninstall(); return out({ ok: true, live: st }, 'Đã tắt theo dõi trực tiếp, status line trở lại như trước.'); }
  if (sub === 'status') { const st = core.liveStatus(); return out({ ok: true, live: st }, st.installed ? 'Theo dõi trực tiếp: đang bật' : 'Theo dõi trực tiếp: đang tắt. Bật bằng: aisw live install'); }
  usageErr('live cần: install | uninstall | status');
}
// Claude Code gọi sau mỗi lượt trả lời. --tee: ghi lại mức đã dùng rồi chuyển nguyên dữ liệu cho status line của người dùng. --line: tự in một dòng ngắn.
// Không bao giờ báo lỗi hay trả mã khác 0 để không làm hỏng status line.
function cmdStatusline(argv) {
  let raw = Buffer.alloc(0); try { raw = fs.readFileSync(0); } catch { /* không có đầu vào */ }
  if (argv.includes('--tee')) { try { fs.writeSync(1, raw); } catch { /* bên nhận đã đóng */ } }
  let r = null; try { r = core.liveRecord(JSON.parse(raw.toString('utf8'))); } catch { /* bỏ qua */ }
  if (argv.includes('--line')) console.log(r ? `${r.name}${r.usage ? ' · ' + usageShort(r.usage) : ''}` : 'AI Switch');
  process.exit(0);
}
function cmdLimits(p, o, name) {
  if (o.clear) core.limitsClear(p, name);
  const rows = core.limitsList(p);
  out({ ok: true, provider: p, cooldownMin: core.cooldownMin(), limited: rows }, rows.length ? rows.map(r => `${r.name}: hết limit ${r.minutes} phút trước, ${r.until ? 'reset lúc ' + when(r.until) : 'còn chờ ' + r.leftMinutes + ' phút'}`).join('\n') : '(không có tài khoản nào đang trong thời gian chờ)');
}
async function cmdPrune(p, o) {
  const days = o.days ? parseInt(o.days, 10) : 30; if (!(days > 0)) usageErr('--days phải là số dương.');
  const rows = core.staleProfiles(p, days);
  if (!rows.length) return out({ ok: true, provider: p, stale: [], removed: [] }, `Không có profile nào quá ${days} ngày chưa đồng bộ.`);
  const removed = [];
  for (const r of rows) {
    let yes = !!o.yes;
    if (!yes && !jsonMode && process.stdin.isTTY) { const rl = require('readline').createInterface({ input: process.stdin, output: process.stderr }); yes = await new Promise(res => rl.question(`Xoá '${r.name}' (${r.email}, ${r.days} ngày chưa đồng bộ)? [y/N] `, a => { rl.close(); res(/^y/i.test(a)); })); }
    if (yes) { core.remove(p, r.name); removed.push(r.name); }
  }
  out({ ok: true, provider: p, stale: rows, removed }, `${rows.length} profile quá ${days} ngày; đã xoá ${removed.length} (vào thùng rác 30 phút, khôi phục: aisw restore).`);
}
function hookExe(o) { return o.exe || (/\.exe$/i.test(process.argv[0]) && !/node(\.exe)?$/i.test(process.argv[0]) ? process.argv[0] : `node ${JSON.stringify(path.resolve(__filename))}`); }
async function cmdHook(sub, o) {
  if (sub === 'sync') { try { core.sync('claude'); } catch { /* im lặng */ } process.exit(0); }
  if (sub === 'flag') {
    // Có giám sát (aisw claude đặt AISW_FLAG): ghi cờ để nó tự chuyển. Không có giám sát: ghi nhớ tài khoản đang dùng là hết limit để giao diện báo và gợi ý chuyển.
    const f = process.env.AISW_FLAG;
    try {
      const j = JSON.parse(fs.readFileSync(0, 'utf8'));
      if (j.error === 'rate_limit') {
        if (f) fs.writeFileSync(f, 'rate_limit ' + new Date().toISOString() + '\n');
        else { const act = core.activeProfile('claude'); if (act) core.markLimited('claude', act); }
      }
    } catch { /* không phải JSON */ }
    process.exit(0);
  }
  if (sub === 'install') { const st = core.hookInstall(hookExe(o)); return out({ ok: true, hook: st }, `Đã gắn hook vào ${st.file} (${st.events.join(', ')}). Bản cũ lưu ở settings.json.aisw.bak.`); }
  if (sub === 'uninstall') { const st = core.hookUninstall(); return out({ ok: true, hook: st }, 'Đã gỡ hook của aisw (hook khác giữ nguyên).'); }
  if (sub === 'status') { const st = core.hookStatus(); return out({ ok: true, hook: st }, st.installed ? `Hook đã gắn: ${st.events.join(', ')}` : 'Chưa gắn hook. Chạy: aisw hook install'); }
  usageErr('hook cần: install | uninstall | status');
}
function cmdCompletions(shell) {
  const cmds = 'list current use run claude usage live limits hook prune save sync login rename rm trash restore health doctor completions';
  const S = {
    bash: `_aisw() { local c=\${COMP_WORDS[1]} cur=\${COMP_WORDS[COMP_CWORD]}; if [ "$COMP_CWORD" = 1 ]; then COMPREPLY=($(compgen -W "${cmds}" -- "$cur")); else case "$c" in use|run|save|rename|rm|health) COMPREPLY=($(compgen -W "$(aisw list --names 2>/dev/null)" -- "$cur"));; completions) COMPREPLY=($(compgen -W "bash zsh fish powershell" -- "$cur"));; esac; fi; }\ncomplete -F _aisw aisw`,
    zsh: `#compdef aisw\n_aisw() { local -a cmds; cmds=(${cmds}); if (( CURRENT == 2 )); then _describe 'lệnh' cmds; else case $words[2] in use|run|save|rename|rm|health) compadd -- \${(f)"$(aisw list --names 2>/dev/null)"};; completions) compadd bash zsh fish powershell;; esac; fi }\ncompdef _aisw aisw`,
    fish: `complete -c aisw -f -n '__fish_use_subcommand' -a '${cmds}'\ncomplete -c aisw -f -n '__fish_seen_subcommand_from use run save rename rm health' -a '(aisw list --names 2>/dev/null)'\ncomplete -c aisw -f -n '__fish_seen_subcommand_from completions' -a 'bash zsh fish powershell'`,
    powershell: `Register-ArgumentCompleter -Native -CommandName aisw -ScriptBlock {\n  param($word, $ast, $pos)\n  $t = $ast.ToString().Trim() -split '\\s+'\n  if ($t.Count -le 2 -and $ast.ToString() -notmatch '\\s$') { '${cmds}'.Split(' ') | Where-Object { $_ -like "$word*" } }\n  elseif ($t[1] -in 'use','run','save','rename','rm','health') { (aisw list --names 2>$null) -split "\`n" | Where-Object { $_ -like "$word*" } }\n  elseif ($t[1] -eq 'completions') { 'bash','zsh','fish','powershell' | Where-Object { $_ -like "$word*" } }\n}`,
  };
  if (!S[shell]) usageErr('Shell phải là bash, zsh, fish hoặc powershell.');
  console.log(S[shell]);
}

// ---- điểm vào ----
async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === 'statusline') return cmdStatusline(argv);
  const sep = argv.indexOf('--');
  const own = sep >= 0 ? argv.slice(0, sep) : argv, rest = sep >= 0 ? argv.slice(sep + 1) : [];
  let parsed;
  try {
    parsed = parseArgs({ args: own, allowPositionals: true, options: { provider: { type: 'string', short: 'p' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' }, names: { type: 'boolean' }, quiet: { type: 'boolean' }, all: { type: 'boolean' }, dir: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, exe: { type: 'string' }, days: { type: 'string' }, yes: { type: 'boolean' }, refresh: { type: 'boolean' }, clear: { type: 'boolean' } } });
  } catch (e) { jsonMode = own.includes('--json'); usageErr(e.message); }
  const o = parsed.values, [cmd, ...pos] = parsed.positionals;
  jsonMode = !!o.json;
  if (o.version) { console.log(pkg.version); return; }
  if (o.help || !cmd || cmd === 'help') { console.log(HELP); return; }
  const p = o.provider || 'claude';
  if (!PROVIDERS.includes(p)) usageErr(`Nhà cung cấp phải là một trong: ${PROVIDERS.join(', ')}.`);
  const need = (n, what) => { if (pos.length < n) usageErr(`Thiếu ${what}.`); };
  switch (cmd) {
    case 'list': case 'ls': return cmdList(p, o);
    case 'current': return cmdCurrent(p);
    case 'use': need(1, 'tên tài khoản'); return cmdUse(p, pos[0]);
    case 'run': need(1, 'tên tài khoản'); return cmdRun(p, pos[0], [...pos.slice(1), ...rest], o);
    case 'claude': return cmdClaude(pos[0], rest);
    case 'limits': return cmdLimits(p, o, pos[0]);
    case 'usage': return cmdUsage(p, pos[0], o);
    case 'live': need(1, 'install | uninstall | status'); return cmdLive(pos[0], o);
    case 'hook': need(1, 'install | uninstall | status'); return cmdHook(pos[0], o);
    case 'prune': return cmdPrune(p, o);
    case 'save': need(1, 'tên'); return cmdSave(p, pos[0]);
    case 'sync': return cmdSync(p, o);
    case 'login': return cmdLogin(p, o);
    case 'rename': need(2, 'tên cũ và tên mới'); return cmdRename(p, pos[0], pos[1]);
    case 'rm': case 'remove': need(1, 'tên tài khoản'); return cmdRm(p, pos[0]);
    case 'trash': return cmdTrash(p);
    case 'restore': need(1, 'mã khôi phục (xem: aisw trash)'); return cmdRestore(p, pos[0]);
    case 'health': return cmdHealth(p, pos[0], o);
    case 'doctor': return cmdDoctor();
    case 'completions': need(1, 'tên shell'); return cmdCompletions(pos[0]);
    default: usageErr(`Lệnh không có: ${cmd}`);
  }
}
main().catch(e => die(CODE_EXIT[e && e.code] || EXIT.error, (e && e.message) || String(e), e && e.code));
