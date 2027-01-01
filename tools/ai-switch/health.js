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
  // stream-json: mỗi dòng một sự kiện, lấy sự kiện "result"; CLI cũ hoặc bản giả chỉ in một dòng thì lấy dòng cuối.
  const rows = jsonLines(r.stdout);
  parsed = rows.filter(x => x && x.type === 'result').pop() || rows.pop() || null;
  const isErr = !!(parsed && parsed.is_error);
  if (r.code === 0 && !isErr) return { state: 'ok', reason: 'ok' };
  const text = [parsed && parsed.result, parsed && parsed.error, r.stderr].filter(x => typeof x === 'string').join(' ').slice(0, 4000);
  if (/please run \/login|invalid api key|(oauth )?token (has )?(expired|been revoked)|authentication[_ ]error|not logged in|invalid[_ ]bearer|\b401\b|unauthorized|refresh token/i.test(text)) return { state: 'relogin', reason: 'rejected' };
  if (/usage limit|rate[ _]limit|limit reached|(hit|reached) (your )?([\w-]+ )?limit|weekly limit|\b429\b|overloaded|credit balance|quota/i.test(text)) return { state: 'limited', reason: 'limited' };
  if (/ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|fetch failed|getaddrinfo|socket hang up/i.test(text)) return { state: 'unknown', reason: 'network' };
  return { state: 'unknown', reason: 'other' };
}

// ---- Mức đã dùng (usage) ----
// Một khung giới hạn: { key: 'five_hour' | 'seven_day' | ..., pct: 0..100 (một chữ số lẻ), resetsAt: epoch giây }. Không có dữ liệu nhạy cảm.
function jsonLines(text) { const out = []; for (const l of String(text || '').split('\n')) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch { /* không phải JSON */ } } return out; }
const WIN_RE = /^[a-z0-9_]{1,40}$/;
function win(key, pct, resetsAt) {
  if (!WIN_RE.test(String(key)) || typeof pct !== 'number' || !isFinite(pct) || typeof resetsAt !== 'number' || !isFinite(resetsAt) || resetsAt <= 0) return null;
  return { key: String(key), pct: Math.round(Math.min(100, Math.max(0, pct)) * 10) / 10, resetsAt: Math.floor(resetsAt) };
}
const sortWins = a => a.filter(Boolean).sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
// Sự kiện rate_limit_event của `claude -p --output-format stream-json`. Trả { windows, rejectedUntil } (rejectedUntil: đang bị chặn tới lúc nào, hoặc null).
function claudeUsage(stdout) {
  const wins = new Map(); let rejectedUntil = null, modelRejected = false, accountRejected = false;
  for (const e of jsonLines(stdout)) {
    const i = e && e.type === 'rate_limit_event' && e.rate_limit_info; if (!i) continue;
    for (const [k, v] of Object.entries(i.unifiedWindows || {})) { const w = v && win(k, typeof v.utilization === 'number' ? v.utilization * 100 : NaN, v.resetsAt); if (w) wins.set(k, w); }
    if (i.rateLimitType && !wins.has(i.rateLimitType)) { const w = win(i.rateLimitType, i.status === 'rejected' ? 100 : typeof i.utilization === 'number' ? i.utilization * 100 : NaN, i.resetsAt); if (w) wins.set(w.key, w); }
    if (i.status === 'rejected') {
      if (/^seven_day_/.test(i.rateLimitType)) modelRejected = true;
      else {
        accountRejected = true;
        if (typeof i.resetsAt === 'number') rejectedUntil = Math.max(rejectedUntil || 0, Math.floor(i.resetsAt));
      }
    }
  }
  return { windows: sortWins([...wins.values()]), rejectedUntil, ...(modelRejected && !accountRejected ? { modelOnly: true } : {}) };
}
// `rate_limits` trong JSON mà Claude Code truyền cho status line.
function statuslineUsage(j) { return sortWins(Object.entries((j && j.rate_limits) || {}).map(([k, v]) => v && win(k, v.used_percentage, v.resets_at))); }
// `rate_limits` trong file phiên của Codex.
function codexUsage(rl) {
  if (!rl || (rl.limit_id && rl.limit_id !== 'codex')) return [];
  const name = m => m === 300 ? 'five_hour' : m === 10080 ? 'seven_day' : 'min_' + m;
  return sortWins(['primary', 'secondary'].map(k => rl[k] && win(name(rl[k].window_minutes), rl[k].used_percent, rl[k].resets_at)));
}

// Dự báo lúc hết limit theo nhịp dùng gần đây (6 giờ với khung tuần, 1 giờ với khung 5 giờ). hist: [[epoch, %]...], số % của máy chủ chỉ tính tới từng 1%.
// null = chưa đủ số liệu hoặc tài khoản không đang dùng; { hitAt: null } = đủ dùng tới lúc reset; { hitAt: epoch } = ước lượng lúc hết.
function forecast(key, hist, pct, resetsAt, at, now) {
  const five = key === 'five_hour', pts = (hist || []).filter(p => p[0] >= at - (five ? 3600 : 21600) && p[0] <= at);
  if (!pts.length || pct >= 100 || now - at > 7200 || resetsAt <= now) return null;
  const span = at - pts[0][0], rise = pct - pts[0][1]; if (span < (five ? 600 : 1800) || rise < 0) return null;
  if (pct + (rise + 1) / span * (resetsAt - at) < 100) return { hitAt: null };   // kể cả khi làm tròn bất lợi nhất vẫn đủ
  if (rise < 3) return null;
  const t = Math.floor(at + (100 - pct) / (rise / span)); return { hitAt: t < resetsAt ? Math.max(t, now) : null };
}

// Biến môi trường sạch cho lần kiểm tra: khoá API / token / nhà cung cấp khác sẽ che mất trạng thái đăng nhập thật.
const STRIP = /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_USE_BEDROCK|CLAUDE_CODE_USE_VERTEX|CLAUDE_CODE_USE_FOUNDRY|CLAUDE_CONFIG_DIR)$/;
function cleanEnv(env) { const o = {}; for (const [k, v] of Object.entries(env)) if (!STRIP.test(k)) o[k] = v; return o; }

// Tham số cho `claude -p "hi"`: không công cụ, không MCP, không lệnh/skill, không đọc cài đặt người dùng, không lưu phiên.
function checkArgs(model = 'haiku') {
  return ['-p', 'hi', '--output-format', 'stream-json', '--verbose', '--model', model, '--tools', '', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--setting-sources', 'project'];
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

module.exports = { forecast, jsonLines, claudeUsage, statuslineUsage, codexUsage, DAY, WARN_DAYS, claudeExpiry, classifyCheck, cleanEnv, checkArgs, loginArgv, terminalSpawn, uniqueName, EMAIL_RE };
