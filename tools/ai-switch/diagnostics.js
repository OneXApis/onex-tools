'use strict';
// Báo cáo chẩn đoán để người dùng gửi cho người hỗ trợ. Không bao giờ chứa token; email và thư mục người dùng bị che.
const { redact } = require('./log');

function buildReport(r, home) {
  const L = [];
  L.push('AI Switch: báo cáo chẩn đoán');
  L.push(`Phiên bản: ${r.app.version} (${r.app.packaged ? 'bản cài' : 'chạy từ mã nguồn'})`);
  L.push(`Electron ${r.app.electron}, Chromium ${r.app.chrome}, Node ${r.app.node}`);
  L.push(`Hệ điều hành: ${r.app.platform} ${r.app.arch} ${r.app.osVersion || ''}`.trim());
  L.push(`Ngôn ngữ hệ thống: ${r.app.locale}`);
  L.push('');
  L.push('Công cụ dòng lệnh:');
  for (const [id, c] of Object.entries(r.clis)) L.push(`  ${id}: ${c.version || 'không tìm thấy hoặc không đọc được phiên bản'} (${c.state})`);
  L.push('');
  L.push('Tài khoản đã lưu (chỉ đếm, không kèm email hay token):');
  for (const p of r.providers) L.push(`  ${p.id}: ${p.total} profile, bình thường ${p.ok}, cần chú ý ${p.check}, cần đăng nhập lại ${p.relogin}; ${p.signedIn ? 'đang đăng nhập trên máy' : 'chưa đăng nhập trên máy'}`);
  L.push('');
  L.push('Nhật ký gần đây:');
  L.push(...(r.logTail.length ? r.logTail.map(l => '  ' + l) : ['  (trống)']));
  return redact(L.join('\n'), home);
}

// Tóm tắt một nhà cung cấp từ list() của core: chỉ số lượng theo trạng thái.
function summarize(id, profiles, current) {
  const by = { ok: 0, check: 0, relogin: 0 };
  for (const x of profiles) by[(x.health && x.health.state) || 'ok'] = (by[(x.health && x.health.state) || 'ok'] || 0) + 1;
  return { id, total: profiles.length, ok: by.ok, check: by.check, relogin: by.relogin, signedIn: !!current };
}

module.exports = { buildReport, summarize };
