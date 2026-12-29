'use strict';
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
      account() {
        const f = j(codexDir, 'auth.json');
        if (!exists(f)) return null;
        const a = readJson(f);
        const p = jwtPayload(a.tokens && a.tokens.id_token);
        if (p.email) return { id: (a.tokens && a.tokens.account_id) || p.email, email: p.email, plan: (p['https://api.openai.com/auth'] || {}).chatgpt_plan_type || '' };
        if (a.OPENAI_API_KEY) return { id: 'api-key', email: '(khoá API)', plan: 'api' };
        return null;
      },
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

  function P(id) { const p = providers[id]; if (!p) throw new Error('Nhà cung cấp không hợp lệ'); return p; }
  function checkName(n) { if (!NAME_RE.test(String(n))) throw new Error('Tên chỉ gồm chữ, số, _ . - (tối đa 64 ký tự)'); }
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
      if (e.isDirectory() && metaOf(p, j(P(p).store, e.name)).id === a.id) return e.name;
    }
    return null;
  }

  function list(p) {
    const prov = P(p), act = activeProfile(p);
    const out = [];
    if (exists(prov.store)) {
      for (const e of fs.readdirSync(prov.store, { withFileTypes: true })) {
        if (!e.isDirectory()) continue;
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
    if (!a) throw new Error('Chưa đăng nhập ' + prov.label + ' trên máy này. Hãy đăng nhập bằng CLI trước.');
    const d = pdir(p, name);
    for (const [pf, src] of Object.entries(prov.files)) if (exists(src)) copyFile(src, j(d, pf));
    writeMeta(p, d, a); touch(d);
    return { name };
  }

  function use(p, name) {
    checkName(name);
    const prov = P(p), d = pdir(p, name);
    for (const r of prov.required) if (!exists(j(d, r))) throw new Error(`Không có profile '${name}'`);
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
    if (!exists(pdir(p, a))) throw new Error(`Không có profile '${a}'`);
    if (exists(pdir(p, b))) throw new Error(`Profile '${b}' đã tồn tại`);
    fs.renameSync(pdir(p, a), pdir(p, b));
  }
  function remove(p, name) {
    checkName(name);
    if (!exists(pdir(p, name))) throw new Error(`Không có profile '${name}'`);
    fs.rmSync(pdir(p, name), { recursive: true, force: true });
  }

  // Thư mục config riêng để chạy song song (claude, codex)
  function side(p, name) {
    checkName(name);
    const prov = P(p); if (!prov.sideEnv) throw new Error(prov.label + ' chưa hỗ trợ chạy song song');
    const d = pdir(p, name); if (!exists(d)) throw new Error(`Không có profile '${name}'`);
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

  return { providers, current, list, save, use, sync, rename, remove, side, activeProfile, checkName, NAME_RE };
}

module.exports = { makeCore, NAME_RE };
