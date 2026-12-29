'use strict';
const { fail } = require('./errors');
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

  function codexAccountFrom(f) {
    if (!exists(f)) return null;
    const a = readJson(f);
    const p = jwtPayload(a.tokens && a.tokens.id_token);
    if (p.email) return { id: (a.tokens && a.tokens.account_id) || p.email, email: p.email, plan: (p['https://api.openai.com/auth'] || {}).chatgpt_plan_type || '' };
    if (a.OPENAI_API_KEY) return { id: 'api-key', email: '(khoá API)', plan: 'api' };
    return null;
  }

  // ---- định nghĩa từng nhà cung cấp ----
  const claudeDir = env.CLAUDE_CONFIG_DIR || j(home, '.claude');
  const claudeState = env.CLAUDE_CONFIG_DIR ? j(claudeDir, '.claude.json') : j(home, '.claude.json');
  const codexDir = env.CODEX_HOME || j(home, '.codex');
  const geminiDir = j(home, '.gemini');

  const providers = {
    claude: {
      label: 'Claude Code', bin: 'claude', sideEnv: 'CLAUDE_CONFIG_DIR',
      store: env.CSWITCH_STORE || j(home, '.claude-profiles'),
      // file trong profile <- file đang dùng
      files: { 'credentials.json': j(claudeDir, '.credentials.json') },
      required: ['credentials.json', 'oauthAccount.json'],
      account() {
        if (!exists(claudeState)) return null;
        const a = readJson(claudeState).oauthAccount;
        return a && a.accountUuid ? { id: a.accountUuid, email: a.emailAddress, plan: a.planDisplayName || '', raw: a } : null;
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
    if (p === 'claude') return { id: m.accountUuid, email: m.emailAddress, plan: m.planDisplayName || '' };
    return { id: m.id, email: m.email, plan: m.plan || '' };
  }

  function current(p) {
    const a = P(p).account();
    return a ? { id: a.id, email: a.email, plan: a.plan } : null;
  }

  function activeProfile(p) {
    const a = P(p).account(); if (!a) return null;
    if (!exists(P(p).store)) return null;
    for (const e of fs.readdirSync(P(p).store, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith('.') && metaOf(p, j(P(p).store, e.name)).id === a.id) return e.name;
    }
    return null;
  }

  function list(p) {
    const prov = P(p), act = activeProfile(p);
    const out = [];
    if (exists(prov.store)) {
      for (const e of fs.readdirSync(prov.store, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue;
        const d = j(prov.store, e.name), m = metaOf(p, d);
        out.push({ name: e.name, email: m.email, plan: m.plan, active: e.name === act, syncedAt: syncedAt(d), hasSide: !!prov.sideEnv });
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  function writeMeta(p, d, a) {
    if (p === 'claude') writeFileAtomic(j(d, 'oauthAccount.json'), JSON.stringify(a.raw, null, 2));
    else writeFileAtomic(j(d, 'account.json'), JSON.stringify({ id: a.id, email: a.email, plan: a.plan }));
  }

  function save(p, name) {
    checkName(name);
    const prov = P(p), a = prov.account();
    if (!a) throw fail('notLoggedIn', 'Chưa đăng nhập ' + prov.label + ' trên máy này. Hãy đăng nhập bằng CLI trước.', { label: prov.label });
    const d = pdir(p, name);
    for (const [pf, src] of Object.entries(prov.files)) if (exists(src)) copyFile(src, j(d, pf));
    writeMeta(p, d, a); touch(d);
    return { name };
  }

  function use(p, name) {
    checkName(name);
    const prov = P(p), d = pdir(p, name);
    for (const r of prov.required) if (!exists(j(d, r))) throw fail('noProfile', `Không có profile '${name}'`, { name });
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
    return current(p);
  }

  function sync(p) {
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
    fs.renameSync(pdir(p, a), pdir(p, b));
  }
  function remove(p, name) {
    checkName(name);
    if (!exists(pdir(p, name))) throw fail('noProfile', `Không có profile '${name}'`, { name });
    fs.rmSync(pdir(p, name), { recursive: true, force: true });
  }

  // Thư mục config riêng để chạy song song (claude, codex)
  function side(p, name) {
    checkName(name);
    const prov = P(p); if (!prov.sideEnv) throw fail('noParallel', prov.label + ' chưa hỗ trợ chạy song song', { label: prov.label });
    const d = pdir(p, name); if (!exists(d)) throw fail('noProfile', `Không có profile '${name}'`, { name });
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
      } else if (fs.statSync(pc).mtimeMs > fs.statSync(sc).mtimeMs) copyFile(pc, sc);
    } else {
      const sa = j(s, 'auth.json'); if (!exists(sa)) copyFile(j(d, 'auth.json'), sa);
    }
    return s;
  }

  // ---- đăng nhập tài khoản mới trong thư mục tạm, không đụng tài khoản chính ----
  const ID_RE = /^[a-f0-9]{12}$/;
  const pendingRoot = p => j(P(p).store, '.pending');
  function pendingDir(p, id) { if (!ID_RE.test(String(id))) throw fail('badSession', 'Mã phiên đăng nhập không hợp lệ'); return j(pendingRoot(p), id); }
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
      return a && a.accountUuid ? { id: a.accountUuid, email: a.emailAddress, plan: a.planDisplayName || '', raw: a } : null;
    }
    return codexAccountFrom(j(d, 'auth.json'));
  }
  function pendingStatus(p, id) { const a = pendingAccount(p, id); return a ? { email: a.email, plan: a.plan } : null; }
  function pendingCancel(p, id) { fs.rmSync(pendingDir(p, id), { recursive: true, force: true }); }
  function pendingSave(p, id, name) {
    checkName(name);
    const a = pendingAccount(p, id); if (!a) throw fail('noNewLogin', 'Chưa thấy đăng nhập mới. Hãy hoàn tất đăng nhập ở cửa sổ đã mở.');
    for (const e of list(p)) { const m = metaOf(p, pdir(p, e.name)); if (m.id === a.id) throw fail('alreadySaved', `Tài khoản này đã được lưu thành '${e.name}'.`, { name: e.name }); }
    const d = pdir(p, name); if (exists(d)) throw fail('exists', `Profile '${name}' đã tồn tại`, { name });
    const src = pendingDir(p, id);
    copyFile(j(src, p === 'claude' ? '.credentials.json' : 'auth.json'), j(d, p === 'claude' ? 'credentials.json' : 'auth.json'));
    writeMeta(p, d, a); touch(d);
    pendingCancel(p, id);   // xoá thư mục tạm có chứa token
    return { name, email: a.email };
  }
  // Dọn thư mục đăng nhập dở dang quá 24 giờ (có chứa token).
  function pendingSweep() {
    for (const p of Object.keys(providers)) {
      const root = pendingRoot(p); if (!exists(root)) continue;
      for (const e of fs.readdirSync(root, { withFileTypes: true })) {
        const full = j(root, e.name);
        try { if (Date.now() - fs.statSync(full).mtimeMs > 24 * 3600 * 1000) fs.rmSync(full, { recursive: true, force: true }); } catch {}
      }
    }
  }

  return { providers, current, list, save, use, sync, rename, remove, side, activeProfile, checkName, NAME_RE, pendingStart, pendingStatus, pendingSave, pendingCancel, pendingSweep };
}

module.exports = { makeCore, NAME_RE };
