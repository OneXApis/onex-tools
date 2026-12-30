'use strict';
// Kiểm tra trước khi phát hành: thẻ phải là ai-switch-v<phiên bản> khớp package.json, và CHANGELOG.md phải có mục cho phiên bản đó.
// Dùng: node scripts/check-release.js [thẻ]   (không truyền thì đọc biến CM_TAG của Codemagic; không có thẻ thì chỉ kiểm tra CHANGELOG)
const fs = require('fs');
const path = require('path');

function check({ version, tag, changelog }) {
  const errors = [];
  if (!/^\d+\.\d+\.\d+$/.test(version || '')) errors.push(`package.json: phiên bản "${version}" không đúng dạng x.y.z`);
  if (tag) {
    const m = /^ai-switch-v(\d+\.\d+\.\d+)$/.exec(tag);
    if (!m) errors.push(`thẻ "${tag}" không đúng dạng ai-switch-vX.Y.Z`);
    else if (m[1] !== version) errors.push(`thẻ ${tag} không khớp phiên bản trong package.json (${version})`);
  }
  const head = new RegExp('^## ' + String(version).replace(/\./g, '\\.') + '(\\s|$)', 'm');
  if (!head.test(changelog || '')) errors.push(`CHANGELOG.md chưa có mục "## ${version}"`);
  return errors;
}

// Phiên bản ở bản Rust/Tauri phải khớp package.json (một nguồn sự thật cho số phiên bản).
function checkVersions({ version, cargoToml, tauriConf }) {
  const errors = [];
  const m = /^\[workspace\.package\][^[]*?version\s*=\s*"([^"]+)"/m.exec(cargoToml || '');
  if (!m || m[1] !== version) errors.push(`rust/Cargo.toml: phiên bản ${m ? m[1] : '(không thấy)'} không khớp package.json (${version})`);
  let t = {}; try { t = JSON.parse(tauriConf); } catch { /* báo bên dưới */ }
  if (t.version !== version) errors.push(`rust/app/tauri.conf.json: phiên bản ${t.version} không khớp package.json (${version})`);
  return errors;
}

function checkDownloadLinks({ version, readme }) {
  const want = `ai-switch-v${version}/AI-Switch-Setup-${version}-x64.exe`;
  return (readme || '').includes(want) ? [] : [`README.md: thiếu liên kết tải trực tiếp ${want}`];
}

module.exports = { check, checkVersions, checkDownloadLinks };

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const tag = process.argv[2] || process.env.CM_TAG || '';
  const rd = f => { try { return fs.readFileSync(path.join(root, 'rust', f), 'utf8'); } catch { return ''; } };
  const errors = [...check({ version: pkg.version, tag, changelog }), ...checkVersions({ version: pkg.version, cargoToml: rd('Cargo.toml'), tauriConf: rd('app/tauri.conf.json') }), ...checkDownloadLinks({ version: pkg.version, readme: fs.readFileSync(path.join(root, 'README.md'), 'utf8') })];
  if (errors.length) { console.error('Kiểm tra phát hành thất bại:\n- ' + errors.join('\n- ')); process.exit(1); }
  console.log(`Kiểm tra phát hành đạt: phiên bản ${pkg.version}${tag ? ', thẻ ' + tag : ' (không có thẻ, chỉ kiểm tra CHANGELOG)'}`);
}
