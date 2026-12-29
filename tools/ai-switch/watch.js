'use strict';
// Nhắc trước khi hết hạn đăng nhập, và phát hiện xung đột với cswitch. Hàm thuần, dễ kiểm thử.

// Danh sách cần nhắc: đã hết hạn hoặc còn <= WITHIN ngày. Mỗi tài khoản nhắc tối đa một lần mỗi ngày (notified: { 'p/name': 'YYYY-MM-DD' }).
function dueReminders(all, notified, today, within = 3) {
  const out = [];
  for (const { provider, profiles } of all) {
    for (const pr of profiles) {
      const h = pr.health || {}; const key = provider + '/' + pr.name;
      const expired = h.state === 'relogin' && (h.reason === 'expired' || h.reason === 'rejected');
      const soon = h.state === 'check' && h.reason === 'expiring' && h.days != null && h.days <= within;
      if (!(expired || soon) || (notified && notified[key] === today)) continue;
      out.push({ key, provider, name: pr.name, email: pr.email || '', expired, days: h.days == null ? null : h.days });
    }
  }
  return out;
}

// Hook của cswitch trong settings.json của Claude Code (ví dụ SessionStart/Stop chạy "cswitch sync") có thể ghi đè cùng thư mục profile.
function detectCswitchHook(settingsText) {
  let j; try { j = JSON.parse(String(settingsText).replace(/^\uFEFF/, '')); } catch { return { conflict: false }; }
  const hooks = j && typeof j === 'object' ? j.hooks : null; if (!hooks || typeof hooks !== 'object') return { conflict: false };
  const events = [];
  const mentions = v => JSON.stringify(v).toLowerCase().includes('cswitch');
  for (const [ev, v] of Object.entries(hooks)) if (mentions(v)) events.push(ev);
  return { conflict: events.length > 0, events };
}
module.exports = { dueReminders, detectCswitchHook };
