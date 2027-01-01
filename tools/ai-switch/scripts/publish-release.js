'use strict';
// Đưa file cài (đã dựng) lên GitHub Releases của repo, kèm SHA256SUMS.txt, để người dùng tải về mà không cần clone hay build.
// Chạy trong CI sau bước dựng (mỗi hệ điều hành chạy một lần và cùng bổ sung vào MỘT release theo thẻ).
//   GITHUB_TOKEN  bắt buộc (quyền ghi Releases); không có thì bỏ qua, KHÔNG làm hỏng bản dựng
//   thẻ           đối số đầu tiên hoặc CM_TAG (ai-switch-vX.Y.Z)
//   --stable      đánh dấu bản chính thức (mặc định là bản tiền phát hành vì chưa ký số)
// Token chỉ nằm trong tiêu đề Authorization; không bao giờ được in ra hay đưa vào thông báo lỗi.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const API = 'https://api.github.com';
const UPLOADS = 'https://uploads.github.com';

function changelogSection(changelog, version) {
  const lines = String(changelog || '').split(/\r?\n/), head = new RegExp('^## ' + String(version).replace(/\./g, '\\.') + '(\\s|$)');
  const i = lines.findIndex(l => head.test(l)); if (i < 0) return '';
  let j = lines.findIndex((l, k) => k > i && /^## /.test(l)); if (j < 0) j = lines.length;
  return lines.slice(i + 1, j).join('\n').trim();
}

function buildNotes({ version, changelog }) {
  return [
    `# AI Switch ${version}`,
    '',
    changelogSection(changelog, version) || '(chưa có ghi chú cho phiên bản này trong CHANGELOG.md)',
    '',
    '## Cài đặt',
    '- **Windows:** tải `AI-Switch-Setup-*.exe`, chạy. Nếu hiện "Windows đã bảo vệ PC của bạn": **Thông tin thêm → Vẫn chạy**.',
    '- **macOS (chip Apple và Intel):** tải file `universal.zip`, mở ra, kéo **AI Switch** vào Applications rồi mở. Bản `.zip` đã ký và notarize; bản `.dmg` cũ thì chưa.',
    '- **Linux:** Ubuntu/Debian tải `.deb` rồi `sudo apt install ./<file>.deb`; bản khác tải `.AppImage`, `chmod +x` rồi mở.',
    '- Hướng dẫn dùng: `tools/ai-switch/docs/GUIDE.md`.',
    '',
    '> Bản dựng sẵn **chưa ký số**. Chỉ tải từ trang này. SHA256 của từng file nằm ở `SHA256SUMS-windows.txt` / `SHA256SUMS-macos.txt` (mỗi hệ điều hành một file, không ghi đè nhau).',
  ].join('\n');
}

async function publish({ repo, tag, token, files, notes, prerelease = true, fetch = globalThis.fetch }) {
  if (!token) throw new Error('thiếu token');
  const call = async (method, url, { json, body, type } = {}) => {
    const res = await fetch(url, { method, headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'ai-switch-release', ...(json ? { 'Content-Type': 'application/json' } : {}), ...(type ? { 'Content-Type': type } : {}) }, body: json ? JSON.stringify(json) : body });
    if (!res.ok && !(method === 'GET' && res.status === 404)) throw new Error(`${method} ${url.replace(API, '').replace(UPLOADS, '')} → HTTP ${res.status}`);   // không in nội dung phản hồi
    return res;
  };
  // 1) tìm release theo thẻ, chưa có thì tạo (gắn vào commit đang dựng nếu CI cung cấp, không thì nhánh mặc định)
  let rel; const got = await call('GET', `${API}/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
  if (got.ok) rel = await got.json();
  else rel = await (await call('POST', `${API}/repos/${repo}/releases`, { json: { tag_name: tag, name: notes.title, body: notes.body, prerelease, draft: false } })).json();
  // 2) tải từng file; trùng tên thì xoá bản cũ trước (dựng lại cùng thẻ)
  const existing = new Map((rel.assets || []).map(a => [a.name, a.id]));
  const uploaded = [];
  for (const f of files) {
    if (existing.has(f.name)) await call('DELETE', `${API}/repos/${repo}/releases/assets/${existing.get(f.name)}`);
    await call('POST', `${UPLOADS}/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(f.name)}`, { body: f.data, type: 'application/octet-stream' });
    uploaded.push(f.name);
  }
  return { releaseId: rel.id, uploaded, created: !got.ok };
}

function collectFiles(dir) {
  const want = /^(AI-Switch-Setup-\d+\.\d+\.\d+-x64\.exe\.sig|AI-Switch-.*\.(exe|dmg|zip|AppImage|deb)|aisw-\d+\.\d+\.\d+-(x64\.exe|macos-(universal|arm64|x64)|linux-(x64|arm64)))$/;
  return (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(f => want.test(f)).map(name => {
    const data = fs.readFileSync(path.join(dir, name));
    return { name, data, sha256: crypto.createHash('sha256').update(data).digest('hex') };
  });
}

module.exports = { publish, buildNotes, changelogSection, collectFiles };

if (require.main === module) {
  (async () => {
    const root = path.join(__dirname, '..');
    const token = process.env.GITHUB_TOKEN;
    const tag = process.argv.find(a => /^ai-switch-v/.test(a)) || process.env.CM_TAG || '';
    if (!token) { console.log('Bỏ qua đưa lên Releases: chưa có GITHUB_TOKEN (khai báo trong nhóm biến bí mật của Codemagic, xem docs/RELEASE.md).'); return; }
    const m = /^ai-switch-v(\d+\.\d+\.\d+)$/.exec(tag);
    if (!m) { console.error('Thiếu hoặc sai thẻ (cần ai-switch-vX.Y.Z), không đưa lên Releases.'); process.exitCode = 1; return; }
    const dirArg = process.argv.indexOf('--dir'), dir = dirArg > 0 ? process.argv[dirArg + 1] : 'dist';   // dist = bản Electron, dist-tauri = bản Tauri
    const files = collectFiles(path.resolve(root, dir));   // chấp nhận cả đường dẫn tuyệt đối (vd. bản dựng macOS tải từ CI)
    if (!files.length) { console.error('Không có file cài trong ' + dir + '/ để đưa lên.'); process.exitCode = 1; return; }
    const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
    const osArg = process.argv.indexOf('--os');   // đưa file dựng ở máy khác lên: --os macos để không ghi đè SHA256SUMS của hệ điều hành này
    const osName = osArg > 0 && /^(windows|macos|linux)$/.test(process.argv[osArg + 1] || '') ? process.argv[osArg + 1] : ({ win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] || process.platform);
    const sumsFile = { name: `SHA256SUMS-${osName}.txt`, data: Buffer.from(files.map(f => `${f.sha256}  ${f.name}`).join('\n') + '\n'), sha256: '' };
    const repo = process.env.CM_REPO_SLUG || 'OneXApis/onex-tools';
    try {
      const r = await publish({ repo, tag, token, files: [...files, sumsFile], prerelease: !process.argv.includes('--stable'), notes: { title: `AI Switch ${m[1]}`, body: buildNotes({ version: m[1], changelog }) } });
      console.log(`Đã đưa lên Releases (${repo}, ${tag}): ${r.uploaded.join(', ')}${r.created ? ' (tạo release mới)' : ' (bổ sung vào release có sẵn)'}`);
    } catch (e) { console.error('Đưa lên Releases thất bại: ' + e.message); process.exitCode = 1; }
  })();
}
