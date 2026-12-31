'use strict';
// Claude Code giả cho test mức đã dùng: in stream-json như bản thật. Email chứa "limit" thì đang hết limit tuần.
const fs = require('fs');
const path = require('path');
let email = ''; try { email = JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || process.env.AI_SWITCH_HOME, '.claude.json'), 'utf8')).oauthAccount.emailAddress; } catch { /* chưa đăng nhập */ }
const now = Math.floor(Date.now() / 1000), p = o => console.log(JSON.stringify(o));
p({ type: 'system', subtype: 'init' });
if (/limit/.test(email)) {
  p({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: now + 3 * 86400, rateLimitType: 'seven_day' } });
  p({ type: 'result', is_error: true, result: "You've hit your weekly limit · resets Jan 2" }); process.exitCode = 1;
} else {
  p({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: now + 86400, rateLimitType: 'seven_day', unifiedWindows: { five_hour: { utilization: 0.2, resetsAt: now + 3600 }, seven_day: { utilization: 0.49, resetsAt: now + 86400 } } } });
  p({ type: 'result', is_error: false, result: 'Hi!' });
}
