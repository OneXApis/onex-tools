'use strict';
const { fail } = require('./errors');
// Xuất/nhập cấu hình giao diện Claude Code (status line, mod panel, theme) qua một file JSON.
// Không chứa token, không chứa settings.json nguyên bản, không chứa dữ liệu ticket (panel-status.json).
const fs = require('fs');
const os = require('os');
const path = require('path');

const TOKEN = '%HOME%';
const MAX_BYTES = 1024 * 1024;
const TEXT_EXT = new Set(['.js', '.json', '.ts', '.tsx', '.md', '.txt']);
const SKIP_DIRS = new Set(['types', 'node_modules', '.git']);   // .claude-plugin/types do Claude tự sinh
const ALLOWED = [/^statusline\.js$/, /^mods\/status-panel\/(?:[\w.-]+\/)*[\w.-]+$/];

function makeUiSync(home = os.homedir()) {
  const cdir = path.join(home, '.claude');
  const fwd = s => s.replace(/\\/g, '/');
  const homeVariants = [fwd(home), home, home.replace(/\\/g, '\\\\')];

  function toToken(text) { let t = text; for (const v of homeVariants) t = t.split(v).join(TOKEN); return t; }
  function fromToken(text, targetHome) { return text.split(TOKEN).join(fwd(targetHome)); }

  function walk(dir, base, out) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = base ? base + '/' + e.name : e.name;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name === 'node_modules' || e.name === '.git') continue; if (rel.endsWith('.claude-plugin/types')) continue; walk(full, rel, out); }
      else if (TEXT_EXT.has(path.extname(e.name).toLowerCase())) out[rel] = fs.readFileSync(full, 'utf8');
    }
  }

  function exportBundle() {
    const files = {};
    const sl = path.join(cdir, 'statusline.js');
    if (fs.existsSync(sl)) files['statusline.js'] = toToken(fs.readFileSync(sl, 'utf8'));
    const mod = path.join(cdir, 'mods', 'status-panel');
    if (fs.existsSync(mod)) { const m = {}; walk(mod, '', m); for (const [k, v] of Object.entries(m)) files['mods/status-panel/' + k] = toToken(v); }
    let theme = null;
    try { theme = JSON.parse(fs.readFileSync(path.join(cdir, 'settings.json'), 'utf8').replace(/^\uFEFF/, '')).theme || null; } catch {}
    return { kind: 'ai-switch-ui', version: 1, createdAt: new Date().toISOString(), theme, files };
  }

  function validate(b) {
    if (!b || b.kind !== 'ai-switch-ui' || b.version !== 1 || typeof b.files !== 'object') throw fail('badBundle', 'File không phải bản xuất giao diện hợp lệ');
    let total = 0;
    for (const [k, v] of Object.entries(b.files)) {
      if (!ALLOWED.some(r => r.test(k)) || k.includes('..')) throw fail('badPath', 'Đường dẫn không được phép: ' + k, { path: k });
      if (typeof v !== 'string') throw fail('badContent', 'Nội dung không hợp lệ: ' + k, { path: k });
      total += v.length; if (total > MAX_BYTES) throw fail('tooBig', 'File quá lớn');
    }
    if (b.theme != null && !/^[\w-]{1,40}$/.test(b.theme)) throw fail('badTheme', 'Theme không hợp lệ');
  }

  // Trả danh sách việc sẽ làm để người dùng xác nhận trước khi ghi.
  function plan(b) { validate(b); return { files: Object.keys(b.files), theme: b.theme || null }; }

  function importBundle(b, { setStatusLine = false } = {}) {
    validate(b);
    const written = [];
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    for (const [k, v] of Object.entries(b.files)) {
      const dest = path.join(cdir, ...k.split('/'));
      if (!path.resolve(dest).startsWith(path.resolve(cdir) + path.sep)) throw fail('outside', 'Đường dẫn ra ngoài thư mục .claude');
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (fs.existsSync(dest)) fs.copyFileSync(dest, dest + '.bak-' + stamp);
      fs.writeFileSync(dest, fromToken(v, home));
      written.push(k);
    }
    // settings.json: chỉ động tới theme (và statusLine nếu người dùng chọn và chưa có)
    const sf = path.join(cdir, 'settings.json');
    let s = {}; try { s = JSON.parse(fs.readFileSync(sf, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { if (fs.existsSync(sf)) throw fail('settingsUnreadable', 'settings.json không đọc được, không ghi đè'); }
    let changed = false;
    if (b.theme && s.theme !== b.theme) { s.theme = b.theme; changed = true; }
    if (setStatusLine && b.files['statusline.js'] && !s.statusLine) { s.statusLine = { type: 'command', command: 'node ' + fwd(path.join(cdir, 'statusline.js')) }; changed = true; }
    if (changed) { if (fs.existsSync(sf)) fs.copyFileSync(sf, sf + '.bak-' + stamp); fs.writeFileSync(sf, JSON.stringify(s, null, 2)); }
    return { written, theme: b.theme || null, statusLineSet: changed && setStatusLine };
  }

  return { exportBundle, plan, importBundle, toToken, fromToken };
}

module.exports = { makeUiSync };
