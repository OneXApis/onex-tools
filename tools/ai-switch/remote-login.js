'use strict';
// Đăng nhập hộ / máy không có trình duyệt: chạy `claude auth login` ẩn, lấy liên kết đăng nhập để chủ tài khoản mở ở nơi khác,
// rồi nhận mã xác nhận chủ tài khoản gửi lại và đưa vào lời nhắc "Paste code here". Token chỉ ở thư mục tạm của lần đăng nhập này.
// Liên kết và mã KHÔNG bao giờ được ghi nhật ký.
const { spawn, spawnSync } = require('child_process');
const { fail } = require('./errors');
const H = require('./health');

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const HOST_RE = /^(?:[a-z0-9-]+\.)*(?:claude\.(?:ai|com)|anthropic\.com)$/i;
const CODE_RE = /^[\w#.~+/=:-]{6,600}$/;

function isAllowedLoginUrl(s) {
  try { const u = new URL(String(s)); return u.protocol === 'https:' && HOST_RE.test(u.hostname) && !u.username && !u.password && String(s).length < 4096; } catch { return false; }
}
function extractUrl(text) {
  const m = String(text).replace(ANSI, '').match(/https:\/\/[^\s"'<>]+/);
  if (!m) return null;
  try { const h = new URL(m[0]).href; return isAllowedLoginUrl(h) ? h : null; } catch { return null; }
}
const validCode = c => typeof c === 'string' && CODE_RE.test(c.trim());

function killTree(child) {
  try {
    if (process.platform === 'win32' && child.pid) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill();
  } catch { /* đã thoát */ }
}
function defaultLaunch(argv, { env }) {
  const opts = { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] };
  return process.platform === 'win32'
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', argv.join(' ')], { ...opts, windowsVerbatimArguments: true })
    : spawn(argv[0], argv.slice(1), opts);
}

function makeRemote({ core, env = process.env, launch = defaultLaunch, urlTimeoutMs = 20000, lifeMs = 10 * 60 * 1000 }) {
  const sessions = new Map();
  const drop = id => { const s = sessions.get(id); if (!s) return; clearTimeout(s.timer); killTree(s.child); sessions.delete(id); };

  async function start(p, opts = {}) {
    if (p !== 'claude') throw fail('noRemote', 'Đăng nhập từ xa hiện chỉ hỗ trợ Claude Code', {});
    const argv = core.loginCommand(p, { email: opts.email || '' });
    const { id, dir } = core.pendingStart(p);
    const runEnv = { ...H.cleanEnv(env), CLAUDE_CONFIG_DIR: dir, BROWSER: process.platform === 'win32' ? 'cmd /c exit' : 'true' };   // làm sạch TRƯỚC rồi mới đặt thư mục cấu hình riêng
    let child; try { child = launch(argv, { env: runEnv }); } catch { core.pendingCancel(p, id); throw fail('noLink', 'Không lấy được liên kết đăng nhập.', {}); }
    let buf = '';
    const sess = { child, timer: setTimeout(() => { drop(id); try { core.pendingCancel(p, id); } catch { /* đã dọn */ } }, lifeMs) };
    if (sess.timer.unref) sess.timer.unref();   // hẹn giờ dọn không được giữ tiến trình ứng dụng sống
    child.on('close', () => { clearTimeout(sess.timer); if (sessions.get(id) === sess) sessions.delete(id); });   // CLI đã thoát: không còn phiên để nhận mã
    sessions.set(id, sess);
    const url = await new Promise(resolve => {
      const t = setTimeout(() => resolve(null), urlTimeoutMs);
      const on = b => { if (buf.length < 65536) buf += b; const u = extractUrl(buf); if (u) { clearTimeout(t); resolve(u); } };
      child.stdout.on('data', on); child.stderr.on('data', on);
      child.on('error', () => { clearTimeout(t); resolve(null); });
      child.on('close', () => { clearTimeout(t); resolve(extractUrl(buf)); });
    });
    if (!url) { drop(id); try { core.pendingCancel(p, id); } catch { /* đã dọn */ } throw fail('noLink', 'Không lấy được liên kết đăng nhập. Hãy thử lại hoặc dùng cách thông thường.', {}); }
    return { id, url };
  }
  function code(id, value) {
    const s = sessions.get(id); if (!s) throw fail('badSession', 'Phiên đăng nhập từ xa đã hết hạn. Hãy bắt đầu lại.', {});
    if (!validCode(value)) throw fail('badCode', 'Mã không hợp lệ. Hãy sao chép lại đầy đủ.', {});
    if (!s.child.stdin || s.child.stdin.destroyed) throw fail('badSession', 'Phiên đăng nhập từ xa đã kết thúc. Hãy bắt đầu lại.', {});
    s.child.stdin.write(value.trim() + '\n');
    return true;
  }
  function cancel(id) { drop(id); }
  function killAll() { for (const id of [...sessions.keys()]) drop(id); }
  return { start, code, cancel, killAll, _sessions: sessions };
}
module.exports = { makeRemote, extractUrl, isAllowedLoginUrl, validCode };
