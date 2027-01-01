'use strict';
// Kiểm thử giao diện đi qua TỪNG NÚT trong ứng dụng thật (dữ liệu giả, CLI giả, không đụng tài khoản thật).
// Dùng: node scripts/e2e.js [--exe <file chạy>] [--app <thư mục ứng dụng>] [--only <kịch bản>]
//   Mặc định: bản đóng gói dist/win-unpacked (hoặc .app trên macOS); nếu không có thì dùng electron trong node_modules.
// Kịch bản nằm ở test/e2e/flows.js. Cần màn hình (cửa sổ ẩn nhưng vẫn dựng giao diện). Không thuộc `npm test` vì cần Electron.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };
function defaultExe() {
  const tauri = path.join(root, 'rust', 'target', 'release', process.platform === 'win32' ? 'ai-switch.exe' : 'ai-switch');
  if (process.argv.includes('--tauri')) return fs.existsSync(tauri) ? { exe: tauri, args: [] } : null;   // bản Tauri (npm run tauri:build hoặc cargo build --release -p ai-switch)
  const packaged = process.platform === 'win32' ? path.join(root, 'dist', 'win-unpacked', 'AI Switch.exe') : null;
  if (packaged && fs.existsSync(packaged)) return { exe: packaged, args: [] };
  try { const e = require('electron'); if (typeof e === 'string' && fs.existsSync(e)) return { exe: e, args: [root] }; } catch { /* chưa cài electron */ }
  return null;
}
const chosen = arg('exe') ? { exe: arg('exe'), args: arg('app') ? [arg('app')] : (/electron(\.exe)?$/i.test(arg('exe')) ? [root] : []) } : defaultExe();
if (!chosen || !fs.existsSync(chosen.exe)) { console.error('Không thấy file chạy. Hãy dựng bộ cài (npm run dist:win) hoặc truyền --exe.'); process.exit(2); }

const flowsSrc = fs.readFileSync(path.join(root, 'test', 'e2e', 'flows.js'), 'utf8');
const nodeBin = process.execPath;
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = email => 'h.' + b64({ email, 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' } }) + '.s';
// Mỗi kịch bản: env (hoặc hàm của thư mục tạm), seed (tuỳ chọn dữ liệu), post (kiểm tra file sau khi chạy, trả mảng bước).
const SCEN = {
  projects: { env: {}, seed: { usage: true } },
  main: { env: { AI_SWITCH_CLAUDE_BIN: nodeBin, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(root, 'test', 'fake-claude.js')]) } },
  managed: { env: { AI_SWITCH_MANAGED: '1', AI_SWITCH_CLAUDE_BIN: nodeBin, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(root, 'test', 'fake-claude-managed.js')]) }, seed: { managed: true } },
  usage: { env: {}, seed: { usage: true, codexGemini: true }, post: h => {
    const st = JSON.parse(fs.readFileSync(path.join(h, '.claude', 'settings.json'), 'utf8'));
    return [{ n: 'file: tắt theo dõi trực tiếp thì settings.json trở lại như cũ', ok: !st.statusLine && st.theme === 'dark-daltonized', x: JSON.stringify(st) }];
  } },
  tray: { env: { AI_SWITCH_PAGE: 'tray.html', AI_SWITCH_CLAUDE_BIN: nodeBin, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(root, 'test', 'fake-claude-usage.js')]) }, seed: { usage: true, codexGemini: true } },
  limit: { env: {}, post: h => {
    const out = []; const ok = (n, c, x) => out.push({ n: 'file: ' + n, ok: !!c, x: x || '' });
    let st = null; try { st = JSON.parse(fs.readFileSync(path.join(h, '.claude', 'settings.json'), 'utf8')); } catch { /* không có */ }
    ok('sau khi gỡ, settings.json còn nguyên cài đặt cũ và không còn hook', st && st.theme === 'dark-daltonized' && !st.hooks, JSON.stringify(st));
    ok('có bản sao lưu settings.json.aisw.bak', fs.existsSync(path.join(h, '.claude', 'settings.json.aisw.bak')));
    return out;
  } },
  addnew: { env: { AI_SWITCH_FAKE_LOGIN: 'moi@congty.vn', AI_SWITCH_FAKE_UUID: 'new-1' } },
  reloginOk: { env: { AI_SWITCH_FAKE_LOGIN: 'het.han@congty.vn', AI_SWITCH_FAKE_UUID: 'u3' } },
  reloginTray: { env: { AI_SWITCH_FAKE_LOGIN: 'het.han@congty.vn', AI_SWITCH_FAKE_UUID: 'u3' } },
  reloginWrong: { env: { AI_SWITCH_FAKE_LOGIN: 'nguoi.la@x.vn', AI_SWITCH_FAKE_UUID: 'zzz' } },
  remote: { env: { AI_SWITCH_REMOTE_FAKE: path.join(root, 'test', 'fake-claude-remote.js') } },
  chrome: { env: {} },
  unsaved: { env: {}, seed: { noActiveProfile: true } },
  providers: { env: {}, seed: { codexGemini: true, codexZero: true } },
  native: {
    env: h => ({ AI_SWITCH_TEST_DIALOGS: JSON.stringify({ folder: path.join(h, 'thu-muc-lam-viec'), exportTo: path.join(h, 'xuat.json'), importFrom: path.join(h, 'xuat.json'), saveText: path.join(h, 'chan-doan.txt') }), AI_SWITCH_TEST_OPENED: path.join(h, 'opened.txt'), AI_SWITCH_CLAUDE_BIN: nodeBin, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(root, 'test', 'fake-claude.js')]) }),
    post: h => {
      const out = []; const ok = (n, c, x) => out.push({ n: 'file: ' + n, ok: !!c, x: x || '' });
      let ex = null; try { ex = JSON.parse(fs.readFileSync(path.join(h, 'xuat.json'), 'utf8')); } catch { /* không có */ }
      ok('file xuất giao diện hợp lệ và có nội dung', ex && ex.files && Object.keys(ex.files).length > 0);
      ok('file xuất giao diện KHÔNG chứa token đăng nhập', ex && !/credentials|oauth_creds|\.credentials|accessToken|refreshToken/i.test(JSON.stringify(ex)));
      let d = ''; try { d = fs.readFileSync(path.join(h, 'chan-doan.txt'), 'utf8'); } catch { /* không có */ }
      ok('báo cáo chẩn đoán đã lưu ra file', d.length > 50);
      ok('báo cáo đã lưu không có email đầy đủ, token, thư mục người dùng', d && !/@congty\.vn|@gmail\.com|accessToken|refreshToken/.test(d) && !d.includes(h));
      let o = ''; try { o = fs.readFileSync(path.join(h, 'opened.txt'), 'utf8'); } catch { /* không có */ }
      ok('nút Báo lỗi mở trang tạo issue của repo (đã chặn mở thật)', /^https:\/\/github\.com\/OneXApis\/onex-tools\/issues\/new\?/m.test(o), o.split('\n')[0].slice(0, 80));
      ok('liên kết báo lỗi không chứa token hay email', !/@|token/i.test(o));
      return out;
    },
  },
  update: {
    env: h => ({ AI_SWITCH_TEST_RELEASES: path.join(h, 'releases.json'), AI_SWITCH_TEST_OPENED: path.join(h, 'opened.txt') }),
    seed: { releases: [{ tag_name: 'ai-switch-v9.9.9', html_url: 'https://github.com/OneXApis/onex-tools/releases/tag/ai-switch-v9.9.9' }, { tag_name: 'claude-switch-v99.0.0', html_url: 'https://github.com/OneXApis/onex-tools/releases/tag/x' }] },
    post: h => { let o = ''; try { o = fs.readFileSync(path.join(h, 'opened.txt'), 'utf8'); } catch { /* không có */ } return [{ n: 'file: nút Xem bản mới mở đúng trang phát hành của repo', ok: /^https:\/\/github\.com\/OneXApis\/onex-tools\/releases\/tag\/ai-switch-v9\.9\.9$/m.test(o), x: o.trim().slice(0, 100) }]; },
  },
};

function seed(home, opt = {}) {
  const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
  const now = Math.floor(Date.now() / 1000);
  const cred = days => ({ claudeAiOauth: { accessToken: 'x', refreshToken: 'r', expiresAt: Date.now() - 1000, refreshTokenExpiresAt: Date.now() + days * 864e5 } });
  const profiles = [
    ['cong-ty', 'u1', 'minh@congty.vn', 'Max', 24, 0], ['ca-nhan', 'u2', 'ca.nhan@gmail.com', 'Pro', 20, 5 * 86400],
    ['het-han', 'u3', 'het.han@congty.vn', 'Pro', -1, 40 * 86400], ['sap-het', 'u4', 'sap.het@congty.vn', 'Pro', 2, 25 * 86400],
    ['khong-refresh', 'u5', 'khong.refresh@congty.vn', 'Pro', null, 19 * 86400], ['them-1', 'u6', 'them@congty.vn', 'Pro', 20, 2 * 86400],
    ['trung-lap', 'u1', 'minh@congty.vn', 'Max', 24, 9 * 86400],
  ];
  for (const [n, id, email, plan, days, age] of profiles) {
    const d = path.join(home, '.claude-profiles', n);
    w(path.join(d, 'credentials.json'), days == null ? { claudeAiOauth: { accessToken: 'x' } } : cred(days));
    w(path.join(d, 'oauthAccount.json'), { accountUuid: id, emailAddress: email, planDisplayName: plan });
    fs.writeFileSync(path.join(d, '.synced'), String(now - age));
  }
  if (opt.usage) for (const [n, wins] of [['cong-ty', [['five_hour', 12, 3600], ['seven_day', 49, 2 * 86400]]], ['ca-nhan', [['seven_day', 97.5, 86400]]], ['them-1', [['five_hour', 60, -600], ['seven_day', 75, 20 * 3600]]]])
    w(path.join(home, '.claude-profiles', n, '.usage.json'), { source: 'check', windows: wins.map(([key, pct, s]) => ({ key, pct, resetsAt: now + s, at: now - 300, ...(n === 'cong-ty' && key === 'seven_day' ? { hist: [[now - 4000, 40]] } : {}) })) });
  w(path.join(home, '.claude', '.credentials.json'), cred(24));
  w(path.join(home, '.claude.json'), { oauthAccount: { accountUuid: 'u1', emailAddress: 'minh@congty.vn', planDisplayName: 'Max' } });
  fs.mkdirSync(path.join(home, 'thu-muc-lam-viec'), { recursive: true });
  // File giao diện Claude Code để xuất/nhập (statusline, mod panel, theme); nội dung giả, không có dữ liệu nhạy cảm.
  fs.writeFileSync(path.join(home, '.claude', 'statusline.js'), "console.log('status');\n");
  fs.mkdirSync(path.join(home, '.claude', 'mods', 'status-panel'), { recursive: true }); fs.writeFileSync(path.join(home, '.claude', 'mods', 'status-panel', 'mod.js'), "module.exports = {};\n");
  w(path.join(home, '.claude', 'settings.json'), { theme: 'dark-daltonized' });
  if (opt.noActiveProfile) for (const n of ['cong-ty', 'trung-lap']) fs.rmSync(path.join(home, '.claude-profiles', n), { recursive: true, force: true });   // tài khoản đang dùng chưa được lưu
  if (opt.managed) {   // chế độ thư mục riêng (macOS): không có file token, danh tính do CLI giả trả lời
    fs.rmSync(path.join(home, '.claude-profiles'), { recursive: true, force: true });
    const mk = (n, cfg, email, loggedIn, days) => {
      const d = path.join(home, '.claude-profiles', n), c = path.join(home, '.claude-profiles', '.cfg', cfg);
      w(path.join(d, '.meta.json'), { cfg }); fs.mkdirSync(c, { recursive: true });
      if (loggedIn) w(path.join(c, '.fake-keychain.json'), { email, exp: Date.now() + days * 864e5 });
    };
    mk('an', 'aaaaaaaaaaaa', 'an@congty.vn', true, 20); mk('binh', 'bbbbbbbbbbbb', 'binh@congty.vn', false, 0); mk('cuong', 'cccccccccccc', 'cuong@congty.vn', true, 2);
  }
  if (opt.releases) w(path.join(home, 'releases.json'), opt.releases);
  if (opt.codexGemini) {
    if(opt.codexZero) w(path.join(home,'.codex-profiles','cx-1','.usage.json'),{source:'app-server',windows:['five_hour','seven_day'].map(key=>({key,pct:0,resetsAt:now+3600,at:now}))});
    const cx = (email, tok) => ({ tokens: { id_token: jwt(email), refresh_token: tok, account_id: email } });
    w(path.join(home, '.codex', 'auth.json'), cx('cx-live@x.vn', 'r0'));                       // đang dùng, chưa lưu
    w(path.join(home, '.codex-profiles', 'cx-1', 'auth.json'), cx('cx1@x.vn', 'r1')); w(path.join(home, '.codex-profiles', 'cx-1', 'account.json'), { id: 'cx1@x.vn', email: 'cx1@x.vn', plan: 'plus' });
    fs.writeFileSync(path.join(home, '.codex-profiles', 'cx-1', '.synced'), String(now - 3 * 86400));
    w(path.join(home, '.gemini', 'oauth_creds.json'), { refresh_token: 'g0', expiry_date: Date.now() + 3600e3 }); w(path.join(home, '.gemini', 'google_accounts.json'), { active: 'g-live@x.vn', old: [] });
    w(path.join(home, '.gemini-profiles', 'gem-1', 'oauth_creds.json'), { refresh_token: 'g1', expiry_date: Date.now() + 3600e3 }); w(path.join(home, '.gemini-profiles', 'gem-1', 'google_accounts.json'), { active: 'g1@x.vn', old: [] });
    w(path.join(home, '.gemini-profiles', 'gem-1', 'account.json'), { id: 'g1@x.vn', email: 'g1@x.vn', plan: '' });
    fs.writeFileSync(path.join(home, '.gemini-profiles', 'gem-1', '.synced'), String(now - 86400));
  }
}

let failed = 0, total = 0;
const only = arg('only');
for (const [name, sc] of Object.entries(SCEN)) {
  if (only && only !== name) continue;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aisw-e2e-'));
  try {
    seed(home, sc.seed || {});
    const shot = path.join(home, 'out.png');
    const src = '(function(){window.__fixtureDir='+JSON.stringify(home)+';' + flowsSrc.replace("'__FLOW__'", JSON.stringify(name)) + '})()';
    const env = { ...process.env, AI_SWITCH_MANAGED: '0', AI_SWITCH_ALLOW_TEST_HOOKS: '1', AI_SWITCH_HOME: home, AI_SWITCH_SHOT: shot, AI_SWITCH_NO_TERMINAL: '1', AI_SWITCH_W: '1000', AI_SWITCH_H: '760', AI_SWITCH_EVAL: src, ...(typeof sc.env === 'function' ? sc.env(home) : sc.env) };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const k of Object.keys(env)) if (/^(ANTHROPIC_|CLAUDE_CODE_OAUTH)/.test(k)) delete env[k];
    // Chạy tối đa 2 lần: lần đầu sau khi dựng có thể chậm vì quét virus, hoặc máy đang bận. Lỗi chuẩn của ứng dụng được ghi để chẩn đoán.
    let res = null, r = null, attempt = 0;
    while (!Array.isArray(res) && attempt < 2) {
      attempt++; fs.rmSync(shot + '.txt', { force: true });
      const errFd = fs.openSync(path.join(home, 'stderr.txt'), 'w');
      r = spawnSync(chosen.exe, chosen.args, { env, timeout: 240000, windowsHide: true, stdio: ['ignore', 'ignore', errFd] });
      fs.closeSync(errFd);
      try { res = JSON.parse(fs.readFileSync(shot + '.txt', 'utf8')); } catch { /* không có kết quả */ }
      if (!Array.isArray(res) && attempt < 2) console.log('  (' + name + ': không có kết quả ở lần 1, mã thoát ' + r.status + ', thử lại)');
    }
    console.log('\n== ' + name);
    if (!Array.isArray(res)) { let se = ''; try { se = fs.readFileSync(path.join(home, 'stderr.txt'), 'utf8').trim().split('\n').slice(-3).join(' | ').slice(0, 300); } catch { /* không có */ } console.log('  KHÔNG CÓ KẾT QUẢ sau 2 lần (mã thoát ' + r.status + ')' + (se ? ' lỗi: ' + se : '')); failed++; total++; continue; }
    if (sc.post) res = res.concat(sc.post(home));
    for (const s of res) { total++; if (!s.ok) failed++; console.log('  ' + (s.ok ? 'ĐẠT ' : 'HỎNG ') + s.n + (s.x && !s.ok ? '  → ' + s.x : '')); }
  } finally { try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* dọn sau */ } }
}
console.log('\n' + (total - failed) + '/' + total + ' bước đạt' + (failed ? ', ' + failed + ' HỎNG' : ''));
process.exitCode = failed ? 1 : 0;
