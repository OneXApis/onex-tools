'use strict';
// Phần thuần (không I/O) của kiểm tra đăng nhập và lệnh đăng nhập: dễ test, không phụ thuộc Electron.
const DAY = 86400000;
const WARN_DAYS = 7;   // còn ≤ 7 ngày thì cảnh báo "sắp hết hạn"

// Hạn đăng nhập THẬT của Claude Code: refreshTokenExpiresAt (ms) trong file đăng nhập. Trượt ~28 ngày kể từ lần làm mới gần nhất.
function claudeExpiry(creds, nowMs = Date.now()) {
  const o = creds && creds.claudeAiOauth; if (!o) return null;
  let t = o.refreshTokenExpiresAt; if (typeof t === 'string') t = Date.parse(t);
  if (typeof t !== 'number' || !isFinite(t)) return null;
  return { at: t, days: Math.floor((t - nowMs) / DAY), expired: t <= nowMs };
}

// Phân loại kết quả của một lần chạy `claude -p "hi"`. Không bao giờ trả nội dung trả lời, chỉ trạng thái.
//   ok       : máy chủ chấp nhận đăng nhập
//   limited  : đăng nhập tốt nhưng đang hết hạn mức (hoặc hết số dư)
//   relogin  : máy chủ từ chối, cần đăng nhập lại
//   unknown  : lỗi mạng, quá giờ, không có CLI... (KHÔNG kết luận là hỏng)
function classifyCheck(r) {
  if (r.timedOut) return { state: 'unknown', reason: 'timeout' };
  if (r.error) return { state: 'unknown', reason: r.error.code === 'ENOENT' ? 'noCli' : 'spawn' };
  let parsed = null;
  try { parsed = JSON.parse(String(r.stdout || '').trim().split('\n').filter(Boolean).pop()); } catch { /* không phải JSON */ }
  const isErr = !!(parsed && parsed.is_error);
  if (r.code === 0 && !isErr) return { state: 'ok', reason: 'ok' };
  const text = [parsed && parsed.result, parsed && parsed.error, r.stderr].filter(x => typeof x === 'string').join(' ').slice(0, 4000);
  if (/please run \/login|invalid api key|(oauth )?token (has )?(expired|been revoked)|authentication[_ ]error|not logged in|invalid[_ ]bearer|\b401\b|unauthorized|refresh token/i.test(text)) return { state: 'relogin', reason: 'rejected' };
  if (/usage limit|rate[ _]limit|limit reached|(hit|reached) (your )?([\w-]+ )?limit|weekly limit|\b429\b|overloaded|credit balance|quota/i.test(text)) return { state: 'limited', reason: 'limited' };
  if (/ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|fetch failed|getaddrinfo|socket hang up/i.test(text)) return { state: 'unknown', reason: 'network' };
  return { state: 'unknown', reason: 'other' };
}

// Biến môi trường sạch cho lần kiểm tra: khoá API / token / nhà cung cấp khác sẽ che mất trạng thái đăng nhập thật.
const STRIP = /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_USE_BEDROCK|CLAUDE_CODE_USE_VERTEX|CLAUDE_CODE_USE_FOUNDRY|CLAUDE_CONFIG_DIR)$/;
function cleanEnv(env) { const o = {}; for (const [k, v] of Object.entries(env)) if (!STRIP.test(k)) o[k] = v; return o; }

// Tham số cho `claude -p "hi"`: không công cụ, không MCP, không lệnh/skill, không đọc cài đặt người dùng, không lưu phiên.
function checkArgs(model = 'haiku') {
  return ['-p', 'hi', '--output-format', 'json', '--model', model, '--tools', '', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--setting-sources', 'project'];
}

// Lệnh đăng nhập. email chỉ để điền sẵn ở trang đăng nhập; sso/console theo tuỳ chọn của CLI.
const EMAIL_RE = /^[^\s"'&|<>^%`$()]{1,64}@[^\s"'&|<>^%`$()]{1,190}$/;
function loginArgv(provider, opts = {}) {
  if (provider === 'claude') {
    const a = ['claude', 'auth', 'login'];
    if (opts.email) { if (!EMAIL_RE.test(opts.email)) throw Object.assign(new Error('Email không hợp lệ'), { code: 'badEmail', params: {} }); a.push('--email', opts.email); }
    if (opts.sso) a.push('--sso');
    return a;
  }
  if (provider === 'codex') return ['codex', 'login'];
  if (provider === 'gemini') return ['gemini'];
  throw new Error('Nhà cung cấp không hợp lệ');
}

// Cách mở cửa sổ terminal chạy lệnh. Trả { file, args, options }. Windows: cửa sổ tự đóng khi thành công, giữ lại khi lỗi để đọc.
function terminalSpawn(platform, label, argv, envExtra, cwd) {
  if (!argv.every(x => /^[\w@.+:=\\/-]+$/.test(x))) throw new Error('Tham số lệnh không an toàn');
  const line = argv.join(' ');
  if (platform === 'win32') {
    const safeLabel = String(label).replace(/[^\w ]/g, '');
    return { file: 'cmd.exe', args: ['/d', '/c', `start "${safeLabel}" cmd /d /c "${line} & if errorlevel 1 pause"`], options: { windowsVerbatimArguments: true, cwd, env: envExtra, detached: true, stdio: 'ignore', windowsHide: false } };
  }
  if (platform === 'darwin') {
    if (cwd && /['"\\`$\n]/.test(String(cwd))) throw new Error('Thư mục có ký tự không an toàn');
    const cd = cwd ? `cd '${cwd}'; ` : '';
    const exp = Object.entries(envExtra || {}).filter(([k]) => /^(CLAUDE_CONFIG_DIR|CODEX_HOME)$/.test(k)).map(([k, v]) => `export ${k}='${String(v).replace(/'/g, '')}';`).join(' ');
    return { file: 'osascript', args: ['-e', `tell application "Terminal" to do script "${cd}${exp} ${line}"`], options: { detached: true, stdio: 'ignore' } };
  }
  return null;
}

// Gợi ý tên profile duy nhất từ email: an, an-2, an-3...
function uniqueName(email, taken) {
  const base = (String(email || 'tai-khoan').split('@')[0].replace(/[^\w.-]/g, '_').replace(/^\.+/, '') || 'tai-khoan').slice(0, 60);
  const set = new Set([...taken].map(s => String(s).toLowerCase()));
  let n = base, i = 2; while (set.has(n.toLowerCase())) n = `${base}-${i++}`;
  return n;
}

module.exports = { DAY, WARN_DAYS, claudeExpiry, classifyCheck, cleanEnv, checkArgs, loginArgv, terminalSpawn, uniqueName, EMAIL_RE };
