'use strict';
// Quy tắc do công ty đặt (tuỳ chọn). Một file JSON do quản trị viên đặt ở nơi người dùng thường không sửa được:
//   Windows: %ProgramData%\AI Switch\policy.json   macOS: /Library/Application Support/AI Switch/policy.json
// Không có file = không hạn chế gì. File sai định dạng bị bỏ qua (không chặn người dùng), kèm cảnh báo trong nhật ký.
const fs = require('fs');
const path = require('path');

const KNOWN = ['claude', 'codex', 'gemini'];
const DEFAULT = Object.freeze({ disableProviders: [], disableHealthCheck: false, lockLanguage: null, disableUpdateCheck: false, disableIssueButton: false, disableRemoteLogin: false });

function policyPath(platform, env) {
  if (env.AI_SWITCH_POLICY) return env.AI_SWITCH_POLICY;
  if (platform === 'win32') return path.join(env.ProgramData || 'C:\\ProgramData', 'AI Switch', 'policy.json');
  if (platform === 'darwin') return '/Library/Application Support/AI Switch/policy.json';
  return null;
}

// Trả { policy, source, problems }. Chỉ nhận các khoá đã biết, đúng kiểu; khoá lạ và giá trị sai bị bỏ qua và ghi vào problems.
function loadPolicy(file) {
  const out = { policy: { ...DEFAULT, disableProviders: [] }, source: null, problems: [] };
  if (!file) return out;
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return out; }   // không có file là bình thường
  out.source = file;
  let j; try { j = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { out.problems.push('không đọc được JSON'); return out; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) { out.problems.push('gốc phải là một đối tượng'); return out; }
  for (const [k, v] of Object.entries(j)) {
    if (k === 'disableProviders') {
      if (Array.isArray(v) && v.every(x => KNOWN.includes(x))) out.policy.disableProviders = [...new Set(v)];
      else out.problems.push('disableProviders: chỉ nhận ' + KNOWN.join(', '));
    } else if (k === 'lockLanguage') {
      if (v === 'vi' || v === 'en' || v === null) out.policy.lockLanguage = v; else out.problems.push("lockLanguage: 'vi', 'en' hoặc null");
    } else if (k === 'disableHealthCheck' || k === 'disableUpdateCheck' || k === 'disableIssueButton' || k === 'disableRemoteLogin') {
      if (typeof v === 'boolean') out.policy[k] = v; else out.problems.push(k + ': true hoặc false');
    } else out.problems.push('khoá lạ: ' + k);
  }
  if (out.policy.disableProviders.length >= KNOWN.length) { out.policy.disableProviders = []; out.problems.push('không được tắt cả ba công cụ; bỏ qua disableProviders'); }
  return out;
}

module.exports = { loadPolicy, policyPath, DEFAULT, KNOWN };
