'use strict';
// Tương thích với công cụ dòng lệnh bên ngoài. AI Switch dựa vào file đăng nhập và lệnh của các CLI này (không có tài liệu chính thức),
// nên khi gặp phiên bản chưa từng thử chỉ CẢNH BÁO (không chặn) để người dùng biết gửi báo cáo chẩn đoán.
const TESTED = { claude: { major: 2, minors: [1] } };   // đã thử với Claude Code 2.1.x (2.1.318 đến 2.1.358)

function parseVersion(text) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(text || ''));
  return m ? { major: +m[1], minor: +m[2], patch: +m[3], text: m[0] } : null;
}

// state: ok | untested | unknown (có CLI nhưng không đọc được phiên bản) | missing (không có CLI)
function compatState(provider, versionText, found = true) {
  if (!found) return { state: 'missing', version: null };
  const v = parseVersion(versionText);
  if (!v) return { state: 'unknown', version: null };
  const t = TESTED[provider];
  if (!t) return { state: 'untested', version: v.text };
  return { state: t.major === v.major && t.minors.includes(v.minor) ? 'ok' : 'untested', version: v.text };
}

module.exports = { TESTED, parseVersion, compatState };
