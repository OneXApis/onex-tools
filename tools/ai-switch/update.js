'use strict';
// Báo có bản mới (không tự cài). Hỏi danh sách bản phát hành công khai của repo đúng một lần mỗi lần mở (khi người dùng đã bật),
// không gửi gì của người dùng (chỉ một yêu cầu GET không kèm định danh ngoài tên ứng dụng).
const REPO = 'OneXApis/onex-tools';
const TAG_RE = /^ai-switch-v(\d+)\.(\d+)\.(\d+)$/;

function parseVer(s) { const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(s)); return m ? [+m[1], +m[2], +m[3]] : null; }
function newer(a, b) {   // a mới hơn b?
  const x = parseVer(a), y = parseVer(b); if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
// Chọn bản mới nhất cho AI Switch (thẻ ai-switch-vX.Y.Z), bỏ bản nháp. Bản tiền phát hành vẫn tính vì hiện mọi bản đều là tiền phát hành.
function latestFrom(releases) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    const m = r && !r.draft && typeof r.tag_name === 'string' && TAG_RE.exec(r.tag_name); if (!m) continue;
    const v = `${m[1]}.${m[2]}.${m[3]}`;
    if (!best || newer(v, best.version)) best = { version: v, url: typeof r.html_url === 'string' ? r.html_url : `https://github.com/${REPO}/releases` };
  }
  return best;
}
// Chỉ cho mở liên kết thuộc trang phát hành của repo này.
function safeReleaseUrl(u) { return typeof u === 'string' && u.startsWith(`https://github.com/${REPO}/`) ? u : `https://github.com/${REPO}/releases`; }

async function checkUpdate({ current, fetchFn = globalThis.fetch, timeoutMs = 8000 }) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchFn(`https://api.github.com/repos/${REPO}/releases?per_page=30`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ai-switch-update-check' }, signal: ctl.signal });
    if (!res.ok) return { state: 'unknown', reason: 'http' };
    const best = latestFrom(await res.json());
    if (!best) return { state: 'none' };
    return newer(best.version, current) ? { state: 'available', version: best.version, url: safeReleaseUrl(best.url) } : { state: 'current', version: best.version };
  } catch { return { state: 'unknown', reason: 'network' }; }
  finally { clearTimeout(timer); }
}
module.exports = { newer, latestFrom, safeReleaseUrl, checkUpdate, REPO };
