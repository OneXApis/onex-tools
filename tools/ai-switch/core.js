'use strict';
const { fail } = require('./errors');
const H = require('./health');
const { spawn } = require('child_process');
// Logic lưu/chuyển tài khoản cho Claude Code, Codex, Gemini CLI.
// Không bao giờ trả token ra ngoài: mọi hàm công khai chỉ trả email/gói/tên profile.
const fs = require('fs');
const os = require('os');
const path = require('path');

const NAME_RE = /^(?!\.)[\w.-]{1,64}$/;
const now = () => Math.floor(Date.now() / 1000);

function makeCore(home = os.homedir(), env = process.env) {
  const j = (...p) => path.join(...p);
  const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
  const exists = f => fs.existsSync(f);

  function writeFileAtomic(f, data) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + '.tmp' + process.pid;
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    fs.renameSync(tmp, f);
  }
  const copyFile = (a, b) => writeFileAtomic(b, fs.readFileSync(a));

  function jwtPayload(tok) {
    try { return JSON.parse(Buffer.from(String(tok).split('.')[1], 'base64url').toString('utf8')); } catch { return {}; }
  }

  function codexKey(workspace, email) {
    if (!workspace || workspace === 'api-key') return workspace;
    const member = String(email || '').trim().toLowerCase();
    return JSON.stringify([String(workspace).toLowerCase() === member ? '' : workspace, member]);
  }
  function claudeKey(id, meta) {
    const org = meta.organizationUuid || meta.orgId;
    return id && org ? JSON.stringify([id,org]) : id;
  }
  function sameSavedAccount(p, saved, incoming) {
    if (saved.id === incoming.id) return true;
    if (p === 'codex' || !saved.email || !incoming.email || saved.email.toLowerCase() !== incoming.email.toLowerCase()) return false;
    const org = id => { try { const parts = JSON.parse(id); return Array.isArray(parts) ? parts[1] : undefined; } catch { return undefined; } };
    return p === 'gemini' || org(saved.id) === org(incoming.id);
  }
  function codexAccountFrom(f) {
    if (!exists(f)) return null;
    const a = readJson(f);
    const p = jwtPayload(a.tokens && a.tokens.id_token);
    if (p.email) {
      const auth = p['https://api.openai.com/auth'] || {};
      const workspace = a.tokens.account_id || auth.chatgpt_account_id || p.email;
      return { id: codexKey(workspace,p.email), workspace, email: p.email, plan: auth.chatgpt_plan_type || '' };
    }
    if (a.OPENAI_API_KEY) return { id: 'api-key', email: '(khoá API)', plan: 'api' };
    return null;
  }

  // ---- định nghĩa từng nhà cung cấp ----
  const claudeDir = env.CLAUDE_CONFIG_DIR || j(home, '.claude');
  const claudeState = env.CLAUDE_CONFIG_DIR ? j(claudeDir, '.claude.json') : j(home, '.claude.json');
  const codexDir = env.CODEX_HOME || j(home, '.codex');
  const geminiDir = j(home, '.gemini');

  // Chế độ "thư mục cấu hình riêng" (managed): mỗi tài khoản Claude là một thư mục CLAUDE_CONFIG_DIR do chính CLI đăng nhập và tự lưu token
  // (Keychain trên macOS, file trên Windows/Linux). Ứng dụng KHÔNG đọc hay chép token, chỉ hỏi `claude auth status --json`. Mặc định bật trên macOS.
  const managed = env.AI_SWITCH_MANAGED ? env.AI_SWITCH_MANAGED === '1' : process.platform === 'darwin';
  const providers = {
    claude: {
      label: 'Claude Code', bin: 'claude', sideEnv: 'CLAUDE_CONFIG_DIR', check: true, managed,
      store: env.CSWITCH_STORE || j(home, '.claude-profiles'),
      // file trong profile <- file đang dùng
      files: { 'credentials.json': j(claudeDir, '.credentials.json') },
      required: ['credentials.json', 'oauthAccount.json'],
      account() {
        if (!exists(claudeState)) return null;
        const a = readJson(claudeState).oauthAccount;
        return a && a.accountUuid ? { id: claudeKey(a.accountUuid,a), email: a.emailAddress, plan: a.planDisplayName || '', raw: a } : null;
      },
    },
    codex: {
      label: 'Codex', bin: 'codex', sideEnv: 'CODEX_HOME',
      store: j(home, '.codex-profiles'),
      files: { 'auth.json': j(codexDir, 'auth.json') },
      required: ['auth.json', 'account.json'],
      account() { return codexAccountFrom(j(codexDir, 'auth.json')); },
    },
    gemini: {
      label: 'Gemini CLI', bin: 'gemini', sideEnv: null,
      store: j(home, '.gemini-profiles'),
      files: { 'oauth_creds.json': j(geminiDir, 'oauth_creds.json'), 'google_accounts.json': j(geminiDir, 'google_accounts.json') },
      required: ['oauth_creds.json', 'account.json'],
      account() {
        const f = j(geminiDir, 'google_accounts.json');
        if (!exists(f) || !exists(j(geminiDir, 'oauth_creds.json'))) return null;
        const a = readJson(f);
        return a.active ? { id: a.active, email: a.active, plan: '' } : null;
      },
    },
  };

  function P(id) { const p = providers[id]; if (!p) throw fail('badProvider', 'Nhà cung cấp không hợp lệ'); return p; }
  function checkName(n) { if (!NAME_RE.test(String(n))) throw fail('badName', 'Tên chỉ gồm chữ, số, _ . - (tối đa 64 ký tự)'); }
  const pdir = (p, n) => j(P(p).store, n);
  const touch = d => fs.writeFileSync(j(d, '.synced'), String(now()));
  const syncedAt = d => { try { return Number(fs.readFileSync(j(d, '.synced'), 'utf8')); } catch { return 0; } };

  function readAccountMeta(p, d) {
    try { return readJson(j(d, p === 'claude' ? 'oauthAccount.json' : 'account.json')); } catch { return null; }
  }
  function metaOf(p, d) {
    const m = readAccountMeta(p, d); if (!m) return { id: null, email: '', plan: '' };
    if (p === 'claude') return { id: claudeKey(m.accountUuid,m), email: m.emailAddress, plan: m.planDisplayName || '' };
    return { id: p === 'codex' ? codexKey(m.id,m.email) : m.id, email: m.email, plan: m.plan || '' };
  }

  function current(p) {
    if (p === 'claude' && providers.claude.managed) return null;   // chế độ thư mục riêng: không có "tài khoản chính" do ứng dụng quản lý
    const a = P(p).account();
    return a ? { id: a.id, email: a.email, plan: a.plan } : null;
  }

  function activeProfile(p) {
    if (p === 'claude' && providers.claude.managed) return null;
    const a = P(p).account(); if (!a) return null;
    if (!exists(P(p).store)) return null;
    for (const e of fs.readdirSync(P(p).store, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith('.') && metaOf(p, j(P(p).store, e.name)).id === a.id) return e.name;
    }
    return null;
  }

  // Đánh giá ngoại tuyến (không gọi mạng). Claude Code: dùng hạn đăng nhập THẬT (refreshTokenExpiresAt, trượt ~28 ngày).
  // 'relogin' = chắc chắn không dùng được; 'check' = sắp hết hạn hoặc lưu lâu; 'ok'. Với tài khoản đang dùng đọc file đang dùng thật
  // (CLI làm mới liên tục ở đó, bản lưu trong profile có thể cũ).
  const STALE_DAYS = 30;
  function credHealth(p, d, live) {
    const key = { claude: 'credentials.json', codex: 'auth.json', gemini: 'oauth_creds.json' }[p];
    const file = live ? Object.values(P(p).files)[0] : j(d, key);
    let c; try { c = readJson(file); } catch { return { state: 'relogin', reason: exists(file) ? 'corrupt' : 'missing' }; }
    const o = (p === 'claude' && c.claudeAiOauth) || c;
    let refresh, exp = null;
    if (p === 'claude') { refresh = o.refreshToken; exp = o.expiresAt || null; }
    else if (p === 'codex') { if (c.OPENAI_API_KEY && !c.tokens) return { state: 'ok', reason: 'apikey' }; refresh = c.tokens && c.tokens.refresh_token; const jp = jwtPayload(c.tokens && c.tokens.id_token); exp = jp.exp ? jp.exp * 1000 : null; }
    else { refresh = c.refresh_token; exp = c.expiry_date || null; }
    if (!refresh) return { state: 'relogin', reason: 'noRefresh', expiresAt: exp };
    if (p === 'claude') {
      const ex = H.claudeExpiry(c);
      if (ex) {
        if (ex.expired) return { state: 'relogin', reason: 'expired', expiresAt: ex.at };
        if (ex.days <= H.WARN_DAYS) return { state: 'check', reason: 'expiring', days: Math.max(0, ex.days), expiresAt: ex.at };
        return { state: 'ok', reason: 'ok', days: ex.days, expiresAt: ex.at };
      }
    }
    if (!live) {
      const at = syncedAt(d);
      if (at && now() - at > STALE_DAYS * 86400) return { state: 'check', reason: 'stale', expiresAt: exp, days: Math.floor((now() - at) / 86400) };
    }
    return { state: 'ok', reason: 'ok', expiresAt: exp };
  }

  function readCheck(d) { try { const c = readJson(j(d, '.check.json')); return c && c.state ? c : null; } catch { return null; } }

  // ---- Token xoay trong thư mục riêng (<profile>/side, dùng khi mở song song hoặc chạy bằng `aisw run`) ----
  // CLI tự làm mới token ngay trong thư mục đó; nếu không chép ngược thì bản lưu của profile thành token cũ và có thể không dùng được nữa.
  const sideCredFile = (p, d) => p === 'claude' ? j(d, 'side', '.credentials.json') : p === 'codex' ? j(d, 'side', 'auth.json') : null;
  const profCredFile = (p, d) => j(d, { claude: 'credentials.json', codex: 'auth.json', gemini: 'oauth_creds.json' }[p]);
  function credValid(p, f) {
    try { const x = readJson(f); if (p === 'claude') return !!(x.claudeAiOauth && x.claudeAiOauth.refreshToken); if (p === 'codex') return !!((x.tokens && x.tokens.refresh_token) || x.OPENAI_API_KEY); return false; } catch { return false; }
  }
  // Trả true nếu đã chép. Chỉ chép khi file ở side mới hơn, hợp lệ (đọc được, còn refresh token) và khác nội dung.
  function syncFromSide(p, name) {
    const d = pdir(p, name), sf = sideCredFile(p, d), pf = profCredFile(p, d);
    if (!sf || !exists(sf) || !exists(pf)) return false;
    try { if (fs.statSync(sf).mtimeMs <= fs.statSync(pf).mtimeMs) return false; } catch { return false; }
    if (!credValid(p, sf)) return false;
    let a, b; try { a = fs.readFileSync(sf); b = fs.readFileSync(pf); } catch { return false; }
    if (Buffer.compare(a, b) === 0) return false;
    copyFile(sf, pf); touch(d); return true;
  }

  // ======== Chế độ thư mục riêng (managed): xem providers.claude.managed ========
  // Bố cục: <store>/<tên>/{.meta.json (cfg: mã thư mục), identity.json (email, gói, hạn: lấy từ `claude auth status --json`)};
  // thư mục cấu hình thật nằm ở <store>/.cfg/<mã> và KHÔNG bao giờ đổi tên/di chuyển (khoá Keychain gắn với đường dẫn).
  const cfgRoot = () => j(P('claude').store, '.cfg');
  const CFG_RE = /^[a-f0-9]{12}$/;
  const cfgPath = id => { if (!CFG_RE.test(String(id))) throw fail('badSession', 'Mã thư mục không hợp lệ'); return j(cfgRoot(), id); };
  const cfgIdOf = name => { const m = readAppMeta(pdir('claude', name)); return m.cfg && CFG_RE.test(m.cfg) ? m.cfg : null; };
  function writeAppMetaRaw(d, m) { writeFileAtomic(j(d, '.meta.json'), JSON.stringify(m)); }
  function claudeRunEnv(cfg) { const e = H.cleanEnv({ ...process.env }); e.CLAUDE_CONFIG_DIR = cfg; return e; }   // làm sạch TRƯỚC rồi mới đặt CLAUDE_CONFIG_DIR
  function claudeBin() {
    let base = []; try { if (env.AI_SWITCH_CLAUDE_BASEARGS) base = JSON.parse(env.AI_SWITCH_CLAUDE_BASEARGS); } catch { /* chỉ để kiểm thử */ }
    return { bin: env.AI_SWITCH_CLAUDE_BIN || 'claude', base };
  }
  // Hỏi CLI ai đang đăng nhập trong thư mục cấu hình này. Không đọc token. Trả null nếu không chạy được CLI.
  async function statusOf(cfg, timeoutMs = 15000) {
    const { bin, base } = claudeBin();
    const r = await runCli(bin, [...base, 'auth', 'status', '--json'], { env: claudeRunEnv(cfg), cwd: os.tmpdir(), timeoutMs });
    if (r.error || r.timedOut) return null;
    try { const x = JSON.parse(String(r.stdout || '').trim()); return x && typeof x === 'object' ? x : null; } catch { return null; }
  }
  function identityFrom(x) {
    const at = x.loginExpiresAt; let exp = typeof at === 'number' ? at : at ? Date.parse(at) : NaN;
    if (isFinite(exp) && exp < 1e12) exp *= 1000;   // giây -> ms
    return { loggedIn: x.loggedIn === true, email: x.email || '', plan: x.subscriptionType || x.planTier || '', org: x.orgName || '', orgId: x.orgId || '', expiresAt: isFinite(exp) ? exp : null, at: now() };
  }
  const readIdentity = d => { try { return readJson(j(d, 'identity.json')); } catch { return null; } };
  async function refreshIdentity(name) {
    checkName(name);
    const id = cfgIdOf(name); if (!id) throw fail('noProfile', `Không có profile '${name}'`, { name });
    const x = await statusOf(cfgPath(id));
    if (!x) return readIdentity(pdir('claude', name));   // không chạy được CLI: giữ bản cũ, không kết luận là hỏng
    const ident = identityFrom(x); writeFileAtomic(j(pdir('claude', name), 'identity.json'), JSON.stringify(ident)); return ident;
  }
  // Làm mới danh tính của mọi profile (song song tối đa 3, bỏ qua bản còn mới dưới maxAgeSec). Gọi trước khi liệt kê.
  async function refreshAll(maxAgeSec = 60) {
    if (!managed) return;
    const names = []; try { for (const e of fs.readdirSync(P('claude').store, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && cfgIdOf(e.name)) { const i = readIdentity(pdir('claude', e.name)); if (!i || now() - i.at >= maxAgeSec) names.push(e.name); } } catch { return; }
    for (let k = 0; k < names.length; k += 3) await Promise.all(names.slice(k, k + 3).map(n => refreshIdentity(n).catch(() => null)));
  }
  function identityHealth(i) {
    if (!i) return { state: 'check', reason: 'unknown' };
    if (!i.loggedIn) return { state: 'relogin', reason: 'loggedOut' };
    if (i.expiresAt) {
      const days = Math.floor((i.expiresAt - Date.now()) / 86400000);
      if (i.expiresAt <= Date.now()) return { state: 'relogin', reason: 'expired', expiresAt: i.expiresAt };
      if (days <= H.WARN_DAYS) return { state: 'check', reason: 'expiring', days: Math.max(0, days), expiresAt: i.expiresAt };
      return { state: 'ok', reason: 'ok', days, expiresAt: i.expiresAt };
    }
    return { state: 'ok', reason: 'ok' };
  }
  function listManaged() {
    const out = [], store = P('claude').store;
    if (!exists(store)) return out;
    for (const e of fs.readdirSync(store, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue;
      const d = j(store, e.name), am = readAppMeta(d); if (!am.cfg) continue;
      const ident = readIdentity(d) || {};
      let health = identityHealth(readIdentity(d));
      const ck = readCheck(d), ckOk = ck && now() - ck.at < 24 * 3600 && ck.at >= (ident.at || 0) - 3600;
      if (ckOk && ck.state === 'relogin' && health.state !== 'relogin') health = { state: 'relogin', reason: 'rejected' };
      out.push({ name: e.name, label: am.label || '', note: am.note || '', pinned: !!am.pinned, dir: am.dir || '', lastUsed: am.lastUsed || null, health, check: ck ? { state: ck.state, reason: ck.reason, at: ck.at } : null, id: ident.email ? claudeKey(String(ident.email).toLowerCase(),ident) : null, email: ident.email || '', plan: ident.plan || '', active: false, syncedAt: ident.at || 0, hasSide: true, limited: limitedAge('claude', e.name), usage: readUsage('claude', e.name) });
    }
    return markUseFirst(out.sort((a, b) => a.name.localeCompare(b.name)), true);
  }
  const noSwap = () => fail('macManaged', 'Chế độ thư mục riêng không đổi tài khoản chính của máy. Hãy dùng "Mở tài khoản này" (aisw run).', {});
  // Xoá thư mục cấu hình: đăng xuất bằng CLI (xoá mục Keychain nếu có) rồi xoá thư mục. Cố gắng hết sức, không chặn.
  function dropCfg(id) {
    if (!id || !CFG_RE.test(id)) return;
    const dir = j(cfgRoot(), id);
    const { bin, base } = claudeBin();
    runCli(bin, [...base, 'auth', 'logout'], { env: claudeRunEnv(dir), cwd: os.tmpdir(), timeoutMs: 8000 }).catch(() => null).then(() => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* dọn lần sau */ } });
  }
  const cfgInUse = id => { try { for (const e of fs.readdirSync(P('claude').store, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && readAppMeta(j(P('claude').store, e.name)).cfg === id) return true; } catch { /* chưa có */ } return false; };

  function list(p) {
    if (p === 'claude' && providers.claude.managed) return listManaged();
    const prov = P(p), act = activeProfile(p);
    const out = [];
    if (exists(prov.store)) {
      for (const e of fs.readdirSync(prov.store, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue;
        try { syncFromSide(p, e.name); } catch { /* không chặn việc liệt kê */ }
        const d = j(prov.store, e.name), m = metaOf(p, d);
        if (p === 'codex') { try { pullCodexUsage(e.name, e.name === act); } catch { /* không có phiên */ } }
        let health = credHealth(p, d, e.name === act);
        const ck = readCheck(d), ckOk = ck && ck.at >= syncedAt(d) && now() - ck.at < 24 * 3600;
        if (ckOk && ck.state === 'relogin' && health.state !== 'relogin') health = { state: 'relogin', reason: 'rejected' };
        else if (ckOk && ck.state === 'ok' && health.state === 'check' && health.reason === 'stale') health = { state: 'ok', reason: 'ok' };
        const am = readAppMeta(d);
        out.push({ name: e.name, label: am.label || '', note: am.note || '', pinned: !!am.pinned, dir: am.dir || '', lastUsed: am.lastUsed || null, health, check: ck ? { state: ck.state, reason: ck.reason, at: ck.at } : null, id: m.id, email: m.email, plan: m.plan, active: e.name === act, syncedAt: syncedAt(d), hasSide: !!prov.sideEnv, limited: limitedAge(p, e.name), usage: readUsage(p, e.name) });
      }
    }
    return markUseFirst(out.sort((a, b) => a.name.localeCompare(b.name)));
  }

  // Nhóm các profile cùng một tài khoản (cùng mã). Giữ bản đang dùng, nếu không thì bản lưu mới nhất.
  function dupPlan(p) {
    const groups = new Map();
    for (const e of list(p)) if (e.id) { if (!groups.has(e.id)) groups.set(e.id, []); groups.get(e.id).push(e); }
    const plan = [];
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const keep = g.slice().sort((x, y) => (y.active - x.active) || (y.syncedAt - x.syncedAt) || x.name.localeCompare(y.name))[0];
      plan.push({ keep: keep.name, email: keep.email, remove: g.filter(x => x !== keep).map(x => x.name) });
    }
    return plan;
  }
  function dedupe(p) {
    const plan = dupPlan(p), removed = [];
    for (const g of plan) for (const n of g.remove) { removeProfileDir(p, n); removed.push(n); }
    return { removed };
  }

  function writeMeta(p, d, a) {
    if (p === 'claude') writeFileAtomic(j(d, 'oauthAccount.json'), JSON.stringify(a.raw, null, 2));
    else writeFileAtomic(j(d, 'account.json'), JSON.stringify({ id: a.workspace || a.id, email: a.email, plan: a.plan }));
  }

  // ---- Siêu dữ liệu riêng của ứng dụng (nhãn, ghi chú, ghim, thư mục mặc định, dùng lần cuối): <profile>/.meta.json, cswitch bỏ qua file này ----
  function readAppMeta(d) { try { const m = readJson(j(d, '.meta.json')); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { return {}; } }
  function setAppMeta(p, name, patch) {
    checkName(name);
    const d = pdir(p, name); if (!exists(d)) throw fail('noProfile', `Không có profile '${name}'`, { name });
    const m = readAppMeta(d), o = patch || {};
    if ('label' in o) { const v = String(o.label || '').trim(); if (v.length > 40) throw fail('badMeta', 'Nhãn tối đa 40 ký tự', { max: 40 }); if (v) m.label = v; else delete m.label; }
    if ('note' in o) { const v = String(o.note || '').trim(); if (v.length > 200) throw fail('badMeta', 'Ghi chú tối đa 200 ký tự', { max: 200 }); if (v) m.note = v; else delete m.note; }
    if ('pinned' in o) { if (o.pinned) m.pinned = true; else delete m.pinned; }
    if ('dir' in o) {
      const v = String(o.dir || '').trim();
      if (!v) delete m.dir;
      else {
        let ok = false; try { ok = v.length <= 400 && path.isAbsolute(v) && fs.statSync(v).isDirectory(); } catch { /* không tồn tại */ }
        if (!ok) throw fail('badDir', 'Thư mục không tồn tại hoặc không phải đường dẫn đầy đủ', {});
        m.dir = v;
      }
    }
    writeFileAtomic(j(d, '.meta.json'), JSON.stringify(m));
    return { name };
  }
  function markUsed(p, name) { try { const d = pdir(p, name), m = readAppMeta(d); m.lastUsed = now(); writeFileAtomic(j(d, '.meta.json'), JSON.stringify(m)); } catch { /* không quan trọng */ } }

  // ---- Xoá có thể hoàn tác: chuyển vào <store>/.deleted-<mili giây>-<tên> và giữ 30 phút (trong đó vẫn có token), quá hạn thì xoá hẳn ----
  const TRASH_KEEP_SEC = 30 * 60, TRASH_RE = /^\.deleted-(\d{10,})-([\w.-]{1,64})$/;
  function trashPurge(p, force) {
    try {
      for (const e of fs.readdirSync(P(p).store, { withFileTypes: true })) {
        const m = e.isDirectory() && TRASH_RE.exec(e.name); if (!m) continue;
        if (force || Date.now() - Number(m[1]) > TRASH_KEEP_SEC * 1000) { if (p === 'claude' && managed) { const cid = readAppMeta(j(P(p).store, e.name)).cfg; if (cid && !cfgInUse(cid)) dropCfg(cid); } try { fs.rmSync(j(P(p).store, e.name), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* lần sau */ } }
      }
    } catch { /* chưa có thư mục lưu */ }
  }
  function trashList(p) {
    trashPurge(p);
    const out = [];
    try {
      for (const e of fs.readdirSync(P(p).store, { withFileTypes: true })) {
        const m = e.isDirectory() && TRASH_RE.exec(e.name); if (!m) continue;
        const am = metaOf(p, j(P(p).store, e.name));
        out.push({ id: e.name, name: m[2], email: am.email || '', at: Math.floor(Number(m[1]) / 1000), expiresAt: Math.floor(Number(m[1]) / 1000) + TRASH_KEEP_SEC, ms: Number(m[1]) });
      }
    } catch { /* chưa có */ }
    return out.sort((a, b) => (b.ms - a.ms) || a.id.localeCompare(b.id));   // mới nhất trước, theo mili giây (cùng giây vẫn có thứ tự chắc chắn)
  }
  function trashRestore(p, id) {
    const m = TRASH_RE.exec(String(id)); if (!m) throw fail('badSession', 'Mã khôi phục không hợp lệ');
    const src = j(P(p).store, id); if (!exists(src)) throw fail('gone', 'Bản đã xoá không còn nữa (đã quá hạn giữ lại).', {});
    if (exists(pdir(p, m[2]))) throw fail('exists', `Profile '${m[2]}' đã tồn tại`, { name: m[2] });
    fs.renameSync(src, pdir(p, m[2]));
    return { name: m[2] };
  }
  // Xoá một profile nguyên khối: rename (atomic, thất bại nếu đang bị giữ) vào thùng rác có hạn.
  function removeProfileDir(p, name) {
    const d = pdir(p, name);
    let ts = Date.now(); while (exists(j(P(p).store, `.deleted-${ts}-${name}`))) ts++;   // hai lần xoá cùng tên trong cùng một mili giây không được đè nhau
    const dest = j(P(p).store, `.deleted-${ts}-${name}`);
    try { fs.renameSync(d, dest); } catch (e) {
      if (e && /^(EBUSY|EPERM|EACCES|ENOTEMPTY)$/.test(e.code)) throw fail('inUse', `Profile '${name}' đang được một cửa sổ khác sử dụng. Hãy đóng cửa sổ đó rồi thử lại.`, { name });
      throw e;
    }
  }
  function save(p, name) {
    if (p === 'claude' && providers.claude.managed) throw noSwap();
    checkName(name);
    const prov = P(p), a = prov.account();
    if (!a) throw fail('notLoggedIn', 'Chưa đăng nhập ' + prov.label + ' trên máy này. Hãy đăng nhập bằng CLI trước.', { label: prov.label });
    for (const e of list(p)) if ((sameSavedAccount(p, e, a)) && e.name !== name) throw fail('alreadySaved', `Tài khoản này đã được lưu thành '${e.name}'.`, { name: e.name });
    const d = pdir(p, name);
    for (const [pf, src] of Object.entries(prov.files)) if (exists(src)) copyFile(src, j(d, pf));
    writeMeta(p, d, a); touch(d);
    return { name };
  }

  function use(p, name) {
    if (p === 'claude' && providers.claude.managed) throw noSwap();
    checkName(name);
    const prov = P(p), d = pdir(p, name);
    for (const r of prov.required) if (!exists(j(d, r))) throw fail('noProfile', `Không có profile '${name}'`, { name });
    try { syncFromSide(p, name); } catch { /* dùng bản đang có */ }
    // 1) ghi ngược token mới nhất vào profile đang active (refresh token có thể đã xoay)
    const act = activeProfile(p);
    if (act) {
      const ad = pdir(p, act);
      for (const [pf, src] of Object.entries(prov.files)) if (exists(src)) copyFile(src, j(ad, pf));
      touch(ad);
    }
    // 2) áp profile đích
    for (const pf of Object.keys(prov.files)) {
      const s = j(d, pf); if (exists(s)) copyFile(s, prov.files[pf]);
    }
    if (p === 'claude') {
      const acc = readJson(j(d, 'oauthAccount.json'));
      let st = { hasCompletedOnboarding: true };
      if (exists(claudeState)) { st = readJson(claudeState); fs.copyFileSync(claudeState, claudeState + '.cswitch.bak'); }
      st.oauthAccount = acc;
      writeFileAtomic(claudeState, JSON.stringify(st, null, 2));
    }
    markUsed(p, name);
    return current(p);
  }

  function sync(p) {
    if (p === 'claude' && providers.claude.managed) throw noSwap();
    const prov = P(p), a = prov.account();
    if (!a) return { action: 'skipped' };
    const act = activeProfile(p);
    if (act) { const d = pdir(p, act); for (const [pf, s] of Object.entries(prov.files)) if (exists(s)) copyFile(s, j(d, pf)); writeMeta(p, d, a); touch(d); return { action: 'updated', name: act }; }
    const base = String(a.email || 'account').split('@')[0].replace(/[^\w.-]/g, '_') || 'account';
    let n = base, i = 2; while (exists(pdir(p, n))) n = `${base}-${i++}`;
    save(p, n); return { action: 'created', name: n };
  }

  function rename(p, a, b) {
    checkName(a); checkName(b);
    if (!exists(pdir(p, a))) throw fail('noProfile', `Không có profile '${a}'`, { name: a });
    if (exists(pdir(p, b))) throw fail('exists', `Profile '${b}' đã tồn tại`, { name: b });
    try { fs.renameSync(pdir(p, a), pdir(p, b)); } catch (e) {
      if (e && /^(EBUSY|EPERM|EACCES|ENOTEMPTY)$/.test(e.code)) throw fail('inUse', `Profile '${a}' đang được một cửa sổ khác sử dụng. Hãy đóng cửa sổ đó rồi thử lại.`, { name: a });
      throw e;
    }
    return { name: b };
  }
  function remove(p, name) {
    checkName(name);
    if (!exists(pdir(p, name))) throw fail('noProfile', `Không có profile '${name}'`, { name });
    removeProfileDir(p, name);
  }

  // Thư mục config riêng để chạy song song (claude, codex)
  function side(p, name) {
    checkName(name);
    const prov = P(p); if (!prov.sideEnv) throw fail('noParallel', prov.label + ' chưa hỗ trợ chạy song song', { label: prov.label });
    const d = pdir(p, name); if (!exists(d)) throw fail('noProfile', `Không có profile '${name}'`, { name });
    if (p === 'claude' && providers.claude.managed) { const id = cfgIdOf(name); if (!id) throw fail('noProfile', `Không có profile '${name}'`, { name }); const c = cfgPath(id); fs.mkdirSync(c, { recursive: true, mode: 0o700 }); mirrorLive(c); markUsed(p, name); return c; }
    try { syncFromSide(p, name); } catch { /* dùng bản đang có */ }
    const s = j(d, 'side');
    if (p === 'claude') {
      const sc = j(s, '.credentials.json'), pc = j(d, 'credentials.json');
      if (!exists(sc)) {
        const acc = readJson(j(d, 'oauthAccount.json'));
        const st = exists(claudeState) ? readJson(claudeState) : { hasCompletedOnboarding: true };
        st.oauthAccount = acc;
        writeFileAtomic(j(s, '.claude.json'), JSON.stringify(st, null, 2));
        const ms = j(claudeDir, 'settings.json'); if (exists(ms)) copyFile(ms, j(s, 'settings.json'));
        copyFile(pc, sc);
      } else { if (fs.statSync(pc).mtimeMs > fs.statSync(sc).mtimeMs) copyFile(pc, sc); mirrorLive(s); }
    } else {
      const sa = j(s, 'auth.json'); if (!exists(sa)) copyFile(j(d, 'auth.json'), sa);
    }
    markUsed(p, name);
    return s;
  }

  // ---- đăng nhập tài khoản mới trong thư mục tạm, không đụng tài khoản chính ----
  const ID_RE = /^[a-f0-9]{12}$/;
  const pendingRoot = p => j(P(p).store, '.pending');
  function pendingDir(p, id) { if (!ID_RE.test(String(id))) throw fail('badSession', 'Mã phiên đăng nhập không hợp lệ'); return p === 'claude' && providers.claude.managed ? j(cfgRoot(), id) : j(pendingRoot(p), id); }
  function pendingStart(p) {
    const prov = P(p);
    if (!prov.sideEnv) throw fail('noOwnLogin', prov.label + ' chưa hỗ trợ đăng nhập riêng trong ứng dụng', { label: prov.label });
    const id = require('crypto').randomBytes(6).toString('hex'), d = pendingDir(p, id);
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    return { id, dir: d };
  }
  function pendingAccount(p, id) {
    const d = pendingDir(p, id); if (!exists(d)) return null;
    if (p === 'claude') {
      const c = j(d, '.credentials.json'), st = j(d, '.claude.json');
      if (!exists(c) || !exists(st)) return null;
      const a = readJson(st).oauthAccount;
      return a && a.accountUuid ? { id: claudeKey(a.accountUuid,a), email: a.emailAddress, plan: a.planDisplayName || '', raw: a } : null;
    }
    return codexAccountFrom(j(d, 'auth.json'));
  }
  // Chế độ thư mục riêng: các hàm này trả Promise (phải hỏi CLI).
  async function pendingStatusManaged(id) { const d = pendingDir('claude', id); if (!exists(d)) return null; const x = await statusOf(d); if (!x || x.loggedIn !== true || !x.email) return null; return { email: x.email, plan: x.subscriptionType || x.planTier || '' }; }
  async function pendingSaveManaged(id, name, relogin) {
    checkName(name);
    const d = pendingDir('claude', id), x = exists(d) ? await statusOf(d) : null;
    if (!x || x.loggedIn !== true || !x.email) throw fail('noNewLogin', 'Chưa thấy đăng nhập mới. Hãy hoàn tất đăng nhập ở cửa sổ đã mở.');
    const ident = identityFrom(x), emailKey = claudeKey(String(x.email).toLowerCase(),ident);
    if (relogin) {
      const d0 = pdir('claude', name); if (!exists(d0)) throw fail('noProfile', `Không có profile '${name}'`, { name });
      const old = readIdentity(d0) || {};
      if (old.email && claudeKey(String(old.email).toLowerCase(),old) !== emailKey) throw fail('wrongAccount', `Bạn đã đăng nhập tài khoản khác (${x.email}). Hãy đăng nhập đúng tài khoản ${old.email}.`, { got: x.email, want: old.email });
      const am = readAppMeta(d0), oldCfg = am.cfg; am.cfg = id; writeAppMetaRaw(d0, am);
      writeFileAtomic(j(d0, 'identity.json'), JSON.stringify(ident)); try { fs.rmSync(j(d0, '.check.json'), { force: true }); } catch {}
      if (oldCfg && oldCfg !== id) dropCfg(oldCfg);
      return { name, email: x.email };
    }
    for (const e of listManaged()) if (e.id === emailKey) throw fail('alreadySaved', `Tài khoản này đã được lưu thành '${e.name}'.`, { name: e.name });
    const d1 = pdir('claude', name); if (exists(d1)) throw fail('exists', `Profile '${name}' đã tồn tại`, { name });
    fs.mkdirSync(d1, { recursive: true, mode: 0o700 });
    writeAppMetaRaw(d1, { cfg: id }); writeFileAtomic(j(d1, 'identity.json'), JSON.stringify(ident)); touch(d1);
    return { name, email: x.email };
  }
  function pendingStatus(p, id) { if (p === 'claude' && providers.claude.managed) return pendingStatusManaged(id); const a = pendingAccount(p, id); return a ? { email: a.email, plan: a.plan } : null; }
  function pendingCancel(p, id) {
    if (p === 'claude' && providers.claude.managed) { if (!cfgInUse(id)) dropCfg(ID_RE.test(String(id)) ? id : null); return; }   // đã gắn với một profile thì giữ lại
    fs.rmSync(pendingDir(p, id), { recursive: true, force: true });
  }
  function pendingSave(p, id, name, relogin) {
    if (p === 'claude' && providers.claude.managed) return pendingSaveManaged(id, name, relogin);
    checkName(name);
    const a = pendingAccount(p, id); if (!a) throw fail('noNewLogin', 'Chưa thấy đăng nhập mới. Hãy hoàn tất đăng nhập ở cửa sổ đã mở.');
    if (relogin) {
      const d0 = pdir(p, name); if (!exists(d0)) throw fail('noProfile', `Không có profile '${name}'`, { name });
      const old = metaOf(p, d0);
      if (old.id !== a.id) throw fail('wrongAccount', `Bạn đã đăng nhập tài khoản khác (${a.email}). Hãy đăng nhập đúng tài khoản ${old.email}.`, { got: a.email, want: old.email });
      copyFile(j(pendingDir(p, id), p === 'claude' ? '.credentials.json' : 'auth.json'), j(d0, p === 'claude' ? 'credentials.json' : 'auth.json'));
      writeMeta(p, d0, a); touch(d0); try { fs.rmSync(j(d0, '.check.json'), { force: true }); } catch {} pendingCancel(p, id);
      return { name, email: a.email };
    }
    for (const e of list(p)) { const m = metaOf(p, pdir(p, e.name)); if (sameSavedAccount(p, m, a)) throw fail('alreadySaved', `Tài khoản này đã được lưu thành '${e.name}'.`, { name: e.name }); }
    const d = pdir(p, name); if (exists(d)) throw fail('exists', `Profile '${name}' đã tồn tại`, { name });
    const src = pendingDir(p, id);
    copyFile(j(src, p === 'claude' ? '.credentials.json' : 'auth.json'), j(d, p === 'claude' ? 'credentials.json' : 'auth.json'));
    writeMeta(p, d, a); touch(d);
    pendingCancel(p, id);   // xoá thư mục tạm có chứa token
    return { name, email: a.email };
  }
  // Dọn thư mục đăng nhập dở dang quá 24 giờ (có chứa token).
  function sweepTemp() {
    try {
      for (const e of fs.readdirSync(os.tmpdir(), { withFileTypes: true })) {
        if (!e.isDirectory() || !/^aisw-(chk|cwd)-/.test(e.name)) continue;
        const full = j(os.tmpdir(), e.name);
        try { if (Date.now() - fs.statSync(full).mtimeMs > 10 * 60 * 1000) fs.rmSync(full, { recursive: true, force: true }); } catch { /* đang dùng */ }
      }
    } catch { /* không đọc được thư mục tạm */ }
  }
  function pendingSweep() {
    sweepTemp();
    for (const p of Object.keys(providers)) {
      try { for (const e of fs.readdirSync(P(p).store, { withFileTypes: true })) if (e.isDirectory() && e.name.startsWith('.trash-')) fs.rmSync(j(P(p).store, e.name), { recursive: true, force: true }); } catch {}
      trashPurge(p);
      const root = pendingRoot(p); if (!exists(root)) continue;
      for (const e of fs.readdirSync(root, { withFileTypes: true })) {
        const full = j(root, e.name);
        try { if (Date.now() - fs.statSync(full).mtimeMs > 24 * 3600 * 1000) fs.rmSync(full, { recursive: true, force: true }); } catch {}
      }
    }
  }

  // ---- Kiểm tra thật bằng một prompt ngắn (chỉ chạy khi người dùng bấm) ----
  let checking = false;
  function runCli(bin, args, { env: e2, cwd, timeoutMs }) {
    return new Promise(resolve => {
      let out = '', err = '', done = false, timedOut = false, timer, hardTimer;
      let child; try { child = spawn(bin, args, { env: e2, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (error) { return resolve({ error }); }
      const finish = r => { if (done) return; done = true; clearTimeout(timer); clearTimeout(hardTimer); resolve(r); };
      timer = setTimeout(() => {
        timedOut = true; try { child.kill(); } catch { /* đã thoát */ }
        hardTimer = setTimeout(() => finish({ timedOut: true, stdout: out, stderr: err }), 3000);   // không chờ vô hạn nếu tiến trình không chịu thoát
      }, timeoutMs);
      child.stdout.on('data', b => { if (out.length < 65536) out += b; });
      child.stderr.on('data', b => { if (err.length < 65536) err += b; });
      child.on('error', error => finish({ error }));
      child.on('close', code => finish(timedOut ? { timedOut: true, stdout: out, stderr: err } : { code, stdout: out, stderr: err }));
    });
  }
  // Trả { state, reason, at } và ghi vào <profile>/.check.json. Không bao giờ trả nội dung trả lời hay token.
  // Profile không phải tài khoản đang dùng: chạy trong thư mục cấu hình tạm chỉ có file đăng nhập của nó; nếu CLI làm mới (xoay) token thì
  // chép ngược vào profile. Tài khoản đang dùng: chạy trên cấu hình thật (CLI tự quản lý file) rồi đồng bộ về profile.
  async function healthCheck(p, name, opts = {}) {
    checkName(name);
    if (p !== 'claude') throw fail('noCheck', 'Kiểm tra thật hiện chỉ hỗ trợ Claude Code', {});
    const d = pdir(p, name);
    const mid = managed ? cfgIdOf(name) : null;
    if (managed ? !mid : !exists(j(d, 'credentials.json'))) throw fail('noProfile', `Không có profile '${name}'`, { name });
    if (!managed) { try { syncFromSide(p, name); } catch { /* dùng bản đang có */ } }
    if (checking) throw fail('checkBusy', 'Đang kiểm tra một tài khoản khác, hãy đợi xong.');
    checking = true;
    let tmp = null, cwd = null;
    try {
      const bin = opts.bin || env.AI_SWITCH_CLAUDE_BIN || 'claude';
      let envBase = []; try { if (env.AI_SWITCH_CLAUDE_BASEARGS) envBase = JSON.parse(env.AI_SWITCH_CLAUDE_BASEARGS); } catch { /* chỉ để kiểm thử */ }
      const args = [...(opts.baseArgs || envBase), ...H.checkArgs(opts.model)];
      const active = managed ? false : activeProfile(p) === name;
      const runEnv = H.cleanEnv({ ...process.env, ...(opts.env || {}) });
      cwd = fs.mkdtempSync(j(os.tmpdir(), 'aisw-cwd-'));
      if (managed) runEnv.CLAUDE_CONFIG_DIR = cfgPath(mid);   // CLI tự đọc đăng nhập của nó, ứng dụng không chạm token
      else if (!active) {
        tmp = fs.mkdtempSync(j(os.tmpdir(), 'aisw-chk-'));
        copyFile(j(d, 'credentials.json'), j(tmp, '.credentials.json'));
        writeFileAtomic(j(tmp, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, oauthAccount: readJson(j(d, 'oauthAccount.json')) }));
        runEnv.CLAUDE_CONFIG_DIR = tmp;
      }
      const res = await runCli(bin, args, { env: runEnv, cwd, timeoutMs: opts.timeoutMs || 60000 });
      const result = H.classifyCheck(res);
      // Kiểm tra thật cho biết tài khoản đang hết hạn mức thì ghi nhớ (giao diện báo, failover bỏ qua); dùng được lại thì xoá dấu cũ.
      const us = H.claudeUsage(res.stdout);
      try { recordUsage(p, name, us.windows, 'check'); } catch { /* không chặn kết quả */ }
      try { if (result.state === 'limited' && !us.modelOnly) markLimited(p, name, us.rejectedUntil); else if (result.state === 'ok') limitsClear(p, name); } catch { /* không chặn kết quả */ }
      if (managed) { try { await refreshIdentity(name); } catch { /* giữ bản cũ */ } }
      else if (!active && tmp && result.state !== 'relogin') {
        try {   // token có thể đã xoay: chép ngược nếu file mới hợp lệ và khác bản cũ
          const nc = j(tmp, '.credentials.json'), nj = readJson(nc);
          if (nj.claudeAiOauth && nj.claudeAiOauth.refreshToken && Buffer.compare(fs.readFileSync(nc), fs.readFileSync(j(d, 'credentials.json'))) !== 0) { copyFile(nc, j(d, 'credentials.json')); touch(d); }
        } catch {}
      } else if (active) { try { sync(p); } catch {} }
      const rec = { state: result.state, reason: result.reason, at: now() };
      writeFileAtomic(j(d, '.check.json'), JSON.stringify(rec));
      return rec;
    } finally {
      checking = false;
      for (const x of [tmp, cwd]) if (x) { try { fs.rmSync(x, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); } catch { /* sweepTemp sẽ dọn lần khởi động sau */ } }
    }
  }

  // Lệnh đăng nhập tài khoản mới (argv đã kiểm tra); opts: { email, sso, legacy }.
  function loginCommand(p, opts = {}) { P(p); return opts.legacy && p === 'claude' ? ['claude'] : H.loginArgv(p, opts); }
  function nameFor(p, email) { return H.uniqueName(email, list(p).map(x => x.name)); }


  // ---- Tài khoản vừa hết limit (failover) ----
  // <store>/.limits: mỗi dòng "tên<TAB>epoch" (cùng định dạng cswitch, chỉ có tên và thời điểm, không có token).
  const limitsFile = p => j(P(p).store, '.limits');
  const cooldownMin = () => { const n = parseInt(env.AISW_COOLDOWN_MIN || env.CSWITCH_COOLDOWN_MIN || '', 10); return n > 0 ? n : 60; };
  // Cột thứ ba (tuỳ chọn) là giờ reset thật (epoch giây): có thì tài khoản bị bỏ qua tới đúng lúc đó, không có thì theo thời gian chờ mặc định.
  function readLimits(p) {
    const out = {};
    try { for (const l of fs.readFileSync(limitsFile(p), 'utf8').split(/\r?\n/)) { const [n, t, u] = l.split('\t'); if (n && /^\d+$/.test(t || '')) out[n] = { at: Number(t), until: /^\d+$/.test(u || '') ? Number(u) : null }; } } catch { /* chưa có */ }
    return out;
  }
  function writeLimits(p, obj) {
    const body = Object.entries(obj).map(([n, x]) => `${n}\t${x.at}${x.until ? '\t' + x.until : ''}`).join('\n');
    if (!body) { try { fs.unlinkSync(limitsFile(p)); } catch { /* không có */ } return; }
    writeFileAtomic(limitsFile(p), body + '\n');
  }
  // Khung tính cho cả tài khoản. Khung riêng một model (seven_day_opus…) đầy thì model khác vẫn dùng được nên không khoá tài khoản.
  const acctWins = u => (u ? u.windows : []).filter(w => w.key === 'five_hour' || w.key === 'seven_day' || w.key.startsWith('min_'));
  // until: giờ reset nếu biết; không thì suy từ khung đang gần đầy (>= 95%) trong số liệu đã lưu.
  function markLimited(p, name, until) {
    checkName(name); const o = readLimits(p), u = readUsage(p, name);
    if (!until && u) {   // khung đã đầy 100%: chờ khung reset muộn nhất. Mới gần đầy thì chưa chắc khung nào chặn: lấy khung reset sớm nhất để không khoá nhầm nhiều ngày.
      const near = acctWins(u).filter(w => !w.reset && w.pct >= 95).map(w => [w.pct >= 100, w.resetsAt]), full = near.filter(x => x[0]);
      if (near.length) until = full.length ? Math.max(...full.map(x => x[1])) : Math.min(...near.map(x => x[1]));
    }
    o[name] = { at: now(), until: until && until > now() ? until : null };
    fs.mkdirSync(P(p).store, { recursive: true }); writeLimits(p, o);
  }
  const limitLeft = x => x.until ? Math.ceil((x.until - now()) / 60) : cooldownMin() - Math.floor((now() - x.at) / 60);   // phút còn phải chờ
  // Số phút kể từ lúc hết limit nếu còn trong thời gian chờ, ngược lại null.
  function limitedAge(p, name) { const x = readLimits(p)[name]; return x && limitLeft(x) > 0 ? Math.floor((now() - x.at) / 60) : null; }
  function limitsList(p) {
    const rows = [];
    for (const [name, x] of Object.entries(readLimits(p))) { const left = limitLeft(x); if (left > 0) rows.push({ name, at: x.at, minutes: Math.floor((now() - x.at) / 60), leftMinutes: left, until: x.until }); }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }
  function limitsClear(p, name) { const o = readLimits(p); if (name) delete o[name]; else for (const k of Object.keys(o)) delete o[k]; writeLimits(p, o); }
  // "Nên dùng trước": limit tuần sắp reset (trong 24 giờ) mà còn trên 10%, không dùng thì mất. Chỉ tin số liệu trong 24 giờ, và khung 5 giờ phải còn chỗ.
  const weekWin = u => u && u.windows.find(x => x.key === 'seven_day' && !x.reset), weekReset = u => { const w = weekWin(u); return w ? w.resetsAt : 0; };
  // Đang dùng: tài khoản chính của máy; ở chế độ thư mục riêng (macOS) là tài khoản có phiên vừa báo số trực tiếp trong 1 giờ.
  const inUse = (x, isManaged) => !!x.active || (isManaged && !!x.usage && x.usage.source === 'live' && now() - x.usage.at < 3600);
  function useFirst(x) {
    const w = weekWin(x.usage), five = x.usage && x.usage.windows.find(y => y.key === 'five_hour');
    return !x.inUse && x.limited == null && !(x.health && x.health.state === 'relogin') && !!w && w.resetsAt > now() && w.resetsAt - now() <= 86400 && now() - w.at <= 86400 && w.pct < 90 && !(five && five.pct >= 80);
  }
  const markUseFirst = (rows, isManaged) => { for (const x of rows) { x.inUse = inUse(x, isManaged); x.useFirst = useFirst(x); } return rows; };
  // Tài khoản kế tiếp khi hết limit: bỏ qua đã thử, đang trong thời gian chờ, cần đăng nhập lại. Ghim trước, rồi sắp reset (sớm nhất trước), rồi còn nhiều hạn mức nhất (chưa có số liệu coi như 50%), rồi theo tên.
  // Nhiều profile có thể là cùng một tài khoản: một bản hết limit thì bỏ qua cả nhóm.
  const usedOf = x => { const w = acctWins(x.usage); return w.length ? Math.max(...w.map(y => y.pct)) : 50; };
  function nextAccount(p, tried = []) {
    const all = list(p), spent = new Set(all.filter(x => x.id && (tried.includes(x.name) || x.limited != null)).map(x => x.id));
    const c = all.filter(x => !tried.includes(x.name) && !spent.has(x.id) && x.limited == null && !(x.health && x.health.state === 'relogin'));
    const hr = x => x.useFirst ? Math.floor(weekReset(x.usage) / 3600) : Infinity, cmp = (a, b) => a === b ? 0 : a - b;
    c.sort((a, b) => (b.pinned - a.pinned) || cmp(hr(a), hr(b)) || (usedOf(a) - usedOf(b)) || a.name.localeCompare(b.name));
    return c.length ? c[0].name : null;
  }

  // ---- Mức đã dùng: <profile>/.usage.json { source, windows: [{ key, pct, resetsAt, at }] } ----
  const usageFile = (p, n) => j(pdir(p, n), '.usage.json');
  function rawUsage(p, name) { try { const u = readJson(usageFile(p, name)); return Array.isArray(u.windows) ? u : null; } catch { return null; } }
  // Khung đã qua giờ reset: hạn mức đầy lại nên là 0% (reset: true) cho tới khi có số mới, quá 7 ngày thì bỏ. Không còn khung nào thì null.
  function readUsage(p, name) {
    const u = rawUsage(p, name); if (!u) return null; const t = now();
    const windows = u.windows.filter(w => w && w.resetsAt > t - 7 * 86400).map(w => { const gone = w.resetsAt <= t; return { key: w.key, pct: gone ? 0 : w.pct, resetsAt: w.resetsAt, at: w.at || 0, reset: gone, forecast: gone ? null : H.forecast(w.key, w.hist, w.pct, w.resetsAt, w.at || 0, t) }; });
    if (acctWins({ windows }).some(w => w.pct >= 100)) for (const w of windows) w.forecast = null;   // đang hết limit: dự báo của khung khác không còn ý nghĩa
    return windows.length ? { at: Math.max(...windows.map(w => w.at)), source: u.source || 'check', windows } : null;
  }
  // Gộp theo từng khung; số liệu cũ hơn bản đã lưu bị bỏ. Khung báo đầy (100%) thì đánh dấu hết limit tới giờ reset.
  function recordUsage(p, name, windows, source, at = now()) {
    checkName(name); if (!windows || !windows.length || !exists(pdir(p, name))) return false;
    const old = rawUsage(p, name), m = new Map((old ? old.windows : []).filter(w => w && w.resetsAt > now() - 7 * 86400).map(w => [w.key, w])); let changed = false;
    for (const w of windows) { if (w.resetsAt <= now()) continue; const o = m.get(w.key); if (o && o.at > at) continue; 
      // Lịch sử ngắn để dự báo: cùng kỳ (giờ reset lệch dưới 2 phút) thì nối tiếp, sang kỳ mới hoặc % tụt thì làm lại.
      let hist = o && Math.abs(o.resetsAt - w.resetsAt) < 120 && w.pct >= o.pct ? (o.hist || [[o.at, o.pct]]) : [];
      const l = hist[hist.length - 1]; if (!l || l[1] !== w.pct || at - l[0] >= 600) hist = [...hist, [at, w.pct]];
      m.set(w.key, { ...w, at, hist: hist.filter(x => x[0] >= at - 21600).slice(-80) }); changed = true;
    }
    if (!changed) return false;
    writeFileAtomic(usageFile(p, name), JSON.stringify({ source, windows: [...m.values()].sort((a, b) => (a.key < b.key ? -1 : 1)) }));
    const full = acctWins({ windows }).filter(w => w.pct >= 100 && w.resetsAt > now()).sort((a, b) => b.resetsAt - a.resetsAt)[0];
    if (full) {   // đã có dấu tạm (60 phút) hoặc giờ reset sớm hơn: kéo tới giờ reset thật, giữ nguyên lúc bắt đầu
      const o = readLimits(p), c = o[name];
      if (!c || limitLeft(c) <= 0) markLimited(p, name, full.resetsAt); else if ((c.until || 0) < full.resetsAt) { c.until = full.resetsAt; writeLimits(p, o); }
    }
    return true;
  }
  // Codex tự ghi hạn mức vào file phiên (sessions/năm/tháng/ngày/rollout-*.jsonl). Tài khoản đang dùng: chỉ nhận phiên bắt đầu SAU lần chuyển gần nhất, để không gán nhầm số của tài khoản trước.
  function codexLatest(dir, sinceSec) {
    const sub = (d, dirs) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => dirs ? e.isDirectory() : /\.jsonl$/.test(e.name)).map(e => e.name).sort().reverse(); } catch { return []; } };
    const files = [];
    for (const y of sub(dir, true)) { for (const mo of sub(j(dir, y), true)) { for (const da of sub(j(dir, y, mo), true)) { for (const f of sub(j(dir, y, mo, da))) files.push(j(dir, y, mo, da, f)); if (files.length >= 8) break; } if (files.length >= 8) break; } if (files.length >= 8) break; }
    let best = null;
    for (const f of files.slice(0, 8)) {
      let fd; try { fd = fs.openSync(f, 'r'); } catch { continue; }
      try {
        const size = fs.fstatSync(fd).size, head = Buffer.alloc(Math.min(size, 256)); fs.readSync(fd, head, 0, head.length, 0);
        const m = /"timestamp":"([^"]+)"/.exec(head.toString('utf8')), started = m ? Date.parse(m[1]) / 1000 : NaN;
        if (sinceSec && !(started >= sinceSec)) continue;
        const n = Math.min(size, 262144), buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, size - n);
        for (const l of buf.toString('utf8').split('\n').reverse()) {
          if (!l.includes('"rate_limits"')) continue;
          let e; try { e = JSON.parse(l); } catch { continue; }
          const windows = H.codexUsage(e.payload && e.payload.rate_limits), at = Math.floor(Date.parse(e.timestamp) / 1000);
          if (!windows.length || !isFinite(at)) continue;
          if (!best || at > best.at) best = { at, windows };
          break;
        }
      } catch { /* file đang ghi dở */ } finally { fs.closeSync(fd); }
    }
    return best;
  }
  function pullCodexUsage(name, active) {
    const d = pdir('codex', name), found = [codexLatest(j(d, 'side', 'sessions'), 0)];
    if (active) found.push(codexLatest(j(codexDir, 'sessions'), readAppMeta(d).lastUsed || 0));
    for (const u of found) if (u) { const o = rawUsage('codex', name); if (!o || !o.windows.some(w => w.at >= u.at)) recordUsage('codex', name, u.windows, 'live', u.at); }
  }

  // ---- Theo dõi trực tiếp Claude Code: chen một bước vào status line. Claude Code truyền rate_limits cho status line sau mỗi lượt trả lời nên không tốn prompt nào. ----
  // Lệnh ghi vào settings.json: { "<exe>" statusline --tee || cat; } | ( <lệnh cũ> ). Lệnh cũ nhận nguyên dữ liệu; file chạy bị xoá thì "cat" vẫn chuyển tiếp nên status line của người dùng không hỏng.
  const TEE_RE = /^\{ (.+?) statusline --tee \|\| cat; \} \| \( ([\s\S]*) \)$/, SOLO_RE = /(aisw|ai[- ]?switch)[^|]* statusline --line$/i;
  const cmdOf = exe => /^"|\s--?\w|^node /.test(exe) ? slashes(exe) : quoteCmd(slashes(exe));
  const liveKind = st => { const c = String((st && st.statusLine && st.statusLine.command) || ''); return TEE_RE.test(c) ? 'tee' : SOLO_RE.test(c) ? 'solo' : null; };
  function liveStatus() { let st = null; try { st = readJson(settingsFile()); } catch { /* chưa có */ } return { installed: !!liveKind(st), file: settingsFile() }; }
  function liveInstall(exe) {
    if (!exe) throw fail('badArg', 'Thiếu đường dẫn lệnh');
    let st = {}; const f = settingsFile();
    if (exists(f)) st = readJson(f);
    const kind = liveKind(st), cur = String((st.statusLine && st.statusLine.command) || '');
    const orig = kind === 'tee' ? TEE_RE.exec(cur)[2] : kind === 'solo' ? '' : cur;
    if (exists(f)) fs.copyFileSync(f, f + '.aisw.bak');
    st.statusLine = orig ? { ...st.statusLine, command: `{ ${cmdOf(exe)} statusline --tee || cat; } | ( ${orig} )` } : { type: 'command', command: `${cmdOf(exe)} statusline --line` };
    writeFileAtomic(f, JSON.stringify(st, null, 2));
    return liveStatus();
  }
  function liveUninstall() {
    const f = settingsFile(); if (!exists(f)) return liveStatus();
    const st = readJson(f), kind = liveKind(st); if (!kind) return liveStatus();
    fs.copyFileSync(f, f + '.aisw.bak');
    if (kind === 'tee') st.statusLine.command = TEE_RE.exec(st.statusLine.command)[2]; else delete st.statusLine;
    writeFileAtomic(f, JSON.stringify(st, null, 2));
    return liveStatus();
  }
  // Thư mục cấu hình riêng có settings.json riêng: giữ status line (khi một trong hai bên là của ứng dụng) và hook của ứng dụng theo bản chính. Hook và cài đặt khác của người dùng giữ nguyên.
  function mirrorLive(dir) {
    try {
      const f = j(dir, 'settings.json'); let main = {}, own = {};
      try { main = readJson(j(claudeDir, 'settings.json')); } catch { /* chưa có */ }
      if (exists(f)) own = readJson(f);   // file hỏng: để nguyên, không ghi đè
      const before = JSON.stringify(own);
      if (liveKind(main) || liveKind(own)) { if (main.statusLine) own.statusLine = main.statusLine; else delete own.statusLine; }
      const ours = st => Object.keys(HOOK_EVENTS).flatMap(ev => ((st.hooks && st.hooks[ev]) || []).flatMap(g => (g.hooks || []).filter(isOurHook).map(h => [ev, h])));
      const want = ours(main);
      if (JSON.stringify(want) !== JSON.stringify(ours(own))) { stripHooks(own); for (const [ev, h] of want) { own.hooks = own.hooks || {}; (own.hooks[ev] = own.hooks[ev] || []).push({ hooks: [h] }); } }
      if (JSON.stringify(own) !== before) writeFileAtomic(f, JSON.stringify(own, null, 2));
    } catch { /* không chặn việc mở CLI */ }
  }
  // Tài khoản của phiên đang chạy (theo thư mục cấu hình của phiên đó).
  function liveAccount() {
    if (!managed) return activeProfile('claude');
    const id = env.CLAUDE_CONFIG_DIR ? path.basename(env.CLAUDE_CONFIG_DIR) : ''; if (!CFG_RE.test(id)) return null;
    try { for (const e of fs.readdirSync(P('claude').store, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && cfgIdOf(e.name) === id) return e.name; } catch { /* chưa có */ }
    return null;
  }
  // Nhận JSON của status line. Phiên được ghim với tài khoản ở lần gọi đầu; đổi tài khoản chính giữa chừng thì phiên cũ không được ghi nữa (không biết chắc số đó của ai).
  function liveRecord(input) {
    const name = liveAccount(), sid = String((input && input.session_id) || ''); if (!name || !/^[\w-]{1,80}$/.test(sid)) return null;
    const f = j(P('claude').store, '.live.json'); let m = {}; try { m = readJson(f) || {}; } catch { /* chưa có */ }
    if (!m[sid]) {
      m[sid] = { name, at: now() };
      for (const k of Object.keys(m)) if (now() - m[k].at > 7 * 86400) delete m[k];
      writeFileAtomic(f, JSON.stringify(m));
    }
    if (m[sid].name !== name) return null;
    recordUsage('claude', name, H.statuslineUsage(input), 'live');
    return { name, usage: readUsage('claude', name) };
  }
  // Claude Code gọi hook. sync: lưu token; phiên mở lại (--continue, --resume) chạy bằng tài khoản hiện tại nên bỏ ghim cũ.
  // flag: lượt chạy lỗi vì hết limit. Có giám sát (aisw claude đặt flagFile) thì ghi cờ để nó tự chuyển, không thì đánh dấu tài khoản của phiên đó.
  function hookEvent(mode, raw, flagFile) {
    let e = {}; try { e = JSON.parse(String(raw || '').replace(/^\uFEFF/, '')) || {}; } catch { /* không phải JSON */ }
    if (mode === 'sync') {
      try { sync('claude'); } catch { /* chưa đăng nhập */ }
      if (e.hook_event_name === 'SessionStart' && e.source === 'resume') { const f = j(P('claude').store, '.live.json'); try { const m = readJson(f); if (m[e.session_id]) { delete m[e.session_id]; writeFileAtomic(f, JSON.stringify(m)); } } catch { /* chưa có */ } }
    } else if (e.error === 'rate_limit') {
      if (flagFile) fs.writeFileSync(flagFile, 'rate_limit ' + new Date().toISOString() + '\n');
      else {
        const a = liveAccount();
        const pins = j(P('claude').store, '.live.json');
        if (e.session_id && exists(pins)) {
          const pin = readJson(pins)[e.session_id];
          if (pin && pin.name !== a) return;
        }
        if (a) markLimited('claude', a);
      }
    }
  }
  // Profile lâu chưa đồng bộ (mặc định 30 ngày).
  function staleProfiles(p, days = 30) {
    return list(p).filter(x => !x.active && x.syncedAt && now() - x.syncedAt > days * 86400).map(x => ({ name: x.name, email: x.email, days: Math.floor((now() - x.syncedAt) / 86400) }));
  }

  // ---- Hook của Claude Code (settings.json): tự lưu token + báo hết limit ----
  const settingsFile = () => j(claudeDir, 'settings.json');
  const isOurHook = h => /\bhook (sync|flag)\s*$/.test(String(h.command || '')) && /aisw|ai[- ]?switch/i.test(String(h.command || ''));
  const HOOK_EVENTS = { SessionStart: 'sync', SessionEnd: 'sync', StopFailure: 'flag' };
  // Claude Code chạy lệnh hook qua bash (cả trên Windows): dấu \ trong đường dẫn bị nuốt (C:\Users\x -> C:Usersx). Luôn dùng dấu / cho phần đường dẫn.
  const slashes = s => /^"|\s--?\w|^node /.test(s) ? s : s.replace(/\\/g, '/');
  const quoteCmd = s => /\s/.test(s) ? `"${s}"` : s;
  function hookStatus() {
    let st; try { st = readJson(settingsFile()); } catch { return { installed: false, events: [], file: settingsFile() }; }
    const events = [];
    for (const ev of Object.keys(HOOK_EVENTS)) for (const g of (st.hooks && st.hooks[ev]) || []) for (const h of g.hooks || []) if (isOurHook(h)) events.push(ev);
    return { installed: Object.keys(HOOK_EVENTS).every(e => events.includes(e)), events: [...new Set(events)], file: settingsFile() };
  }
  // exe: đường dẫn lệnh chạy hook (đã đủ để gọi "<exe> hook sync|flag"). Giữ nguyên mọi hook khác của người dùng.
  function hookInstall(exe) {
    if (!exe) throw fail('badArg', 'Thiếu đường dẫn lệnh hook');
    let st = {}; const f = settingsFile();
    if (exists(f)) { st = readJson(f); fs.copyFileSync(f, f + '.aisw.bak'); }
    st.hooks = st.hooks || {};
    for (const [ev, mode] of Object.entries(HOOK_EVENTS)) {
      const arr = (st.hooks[ev] = st.hooks[ev] || []);
      for (const g of arr) g.hooks = (g.hooks || []).filter(h => !isOurHook(h));
      st.hooks[ev] = arr.filter(g => (g.hooks || []).length);
      st.hooks[ev].push({ hooks: [{ type: 'command', timeout: 10, command: `${/^"|\s--?\w|^node /.test(exe) ? slashes(exe) : quoteCmd(slashes(exe))} hook ${mode}` }] });
    }
    writeFileAtomic(f, JSON.stringify(st, null, 2));
    return hookStatus();
  }
  function stripHooks(st) {
    for (const ev of Object.keys(st.hooks || {})) {
      st.hooks[ev] = st.hooks[ev].map(g => ({ ...g, hooks: (g.hooks || []).filter(h => !isOurHook(h)) })).filter(g => g.hooks.length);
      if (!st.hooks[ev].length) delete st.hooks[ev];
    }
    if (!Object.keys(st.hooks || {}).length) delete st.hooks;
  }
  function hookUninstall() {
    const f = settingsFile(); if (!exists(f)) return hookStatus();
    const st = readJson(f); fs.copyFileSync(f, f + '.aisw.bak'); stripHooks(st);
    writeFileAtomic(f, JSON.stringify(st, null, 2));
    return hookStatus();
  }

  return { providers, refreshAll, refreshIdentity, current, list, syncFromSide, setAppMeta, trashList, trashRestore, TRASH_KEEP_SEC, healthCheck, loginCommand, nameFor, dupPlan, dedupe, save, use, sync, rename, remove, side, activeProfile, checkName, NAME_RE, pendingStart, pendingStatus, pendingSave, pendingCancel, pendingSweep, markLimited, limitedAge, limitsList, limitsClear, nextAccount, staleProfiles, cooldownMin, hookStatus, hookInstall, hookUninstall, recordUsage, readUsage, liveStatus, liveInstall, liveUninstall, liveRecord, hookEvent };
}

module.exports = { makeCore, NAME_RE };
