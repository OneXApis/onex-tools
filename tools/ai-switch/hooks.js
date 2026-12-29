'use strict';
// Biến môi trường AI_SWITCH_* chỉ để kiểm thử (đổi thư mục người dùng, giả lập đăng nhập, trỏ vào Claude giả...).
// Bản cài đặt xoá chúng ngay khi khởi động để không ai vô tình dùng; muốn dùng khi kiểm thử bản cài, đặt AI_SWITCH_ALLOW_TEST_HOOKS=1.
function stripTestEnv(env, packaged) {
  if (!packaged || env.AI_SWITCH_ALLOW_TEST_HOOKS === '1') return [];
  const removed = [];
  for (const k of Object.keys(env)) if (/^AI_SWITCH_/.test(k)) { delete env[k]; removed.push(k); }
  return removed;
}
module.exports = { stripTestEnv };
