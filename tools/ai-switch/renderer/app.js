'use strict';
// Không dùng innerHTML với dữ liệu: mọi chuỗi đi qua textContent.
const $ = id => document.getElementById(id);
let providers = [], cur = null, toastTimer;

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v === true) n.setAttribute(k, ''); else if (v !== false && v != null) n.setAttribute(k, v); }
  for (const c of kids) n.append(c);
  return n;
}
function toast(msg, err) {
  const t = $('toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, err ? 7000 : 3500);
}
async function run(promise, okMsg) {
  const r = await promise;
  if (!r.ok) { toast(r.error, true); return null; }
  if (okMsg) toast(okMsg);
  return r.data;
}
const age = ts => { if (!ts) return 'chưa rõ'; const s = Math.floor(Date.now() / 1000) - ts; return s < 60 ? 'vừa xong' : s < 3600 ? Math.floor(s / 60) + ' phút trước' : s < 86400 ? Math.floor(s / 3600) + ' giờ trước' : Math.floor(s / 86400) + ' ngày trước'; };

function renderTabs() {
  const nav = $('tabs'); nav.textContent = '';
  for (const p of providers) nav.append(el('button', { role: 'tab', 'aria-selected': String(cur === p.id), onclick: () => select(p.id) }, p.label));
  nav.append(el('button', { role: 'tab', 'aria-selected': String(cur === 'ui'), onclick: () => select('ui') }, 'Đồng bộ giao diện'));
}

async function select(id) {
  cur = id; renderTabs();
  $('accounts').hidden = id === 'ui'; $('sync').hidden = id !== 'ui';
  if (id !== 'ui') await refresh();
}

async function refresh() {
  const p = cur, prov = providers.find(x => x.id === p);
  const d = await run(window.api.overview(p)); if (!d || cur !== p) return;
  const now = $('now'); now.textContent = '';
  now.append(d.current ? el('span', {}, 'Đang đăng nhập: ', el('b', {}, d.current.email), d.current.plan ? ' (' + d.current.plan + ')' : '') : el('span', { class: 'muted' }, 'Chưa đăng nhập ' + prov.label + ' trên máy này.'));
  const w = $('warn'); w.hidden = !d.claudeRunning;
  w.textContent = d.claudeRunning ? 'Đang có phiên Claude chạy. Nên thoát hết trước khi chuyển tài khoản, nếu không phiên đó có thể ghi đè token khi nó làm mới. Có thể dùng "Mở song song" để không đổi tài khoản chính.' : '';
  $('btnSave').disabled = !d.current; $('btnSync').disabled = !d.current;
  const list = $('list'); list.textContent = '';
  $('empty').hidden = d.profiles.length > 0;
  for (const pr of d.profiles) {
    const acts = el('div', { class: 'acts' },
      el('button', { class: 'primary', disabled: pr.active, onclick: () => doUse(pr.name) }, pr.active ? 'Đang dùng' : 'Chuyển sang'),
      el('button', { onclick: () => doLaunch(pr.name, false) }, 'Chuyển và mở ' + prov.label),
      prov.parallel ? el('button', { onclick: () => doLaunch(pr.name, true), title: 'Mở cửa sổ riêng với tài khoản này, không đổi tài khoản chính' }, 'Mở song song') : '',
      el('button', { onclick: () => doRename(pr.name) }, 'Đổi tên'),
      el('button', { class: 'danger', onclick: () => doRemove(pr.name) }, 'Xoá'));
    list.append(el('li', { class: 'card' + (pr.active ? ' active' : '') },
      el('div', { class: 'row' }, el('span', { class: 'name' }, pr.name), pr.active ? el('span', { class: 'badge' }, 'đang dùng') : '', el('span', {}, pr.email || ''), pr.plan ? el('span', { class: 'muted' }, pr.plan) : '', el('span', { class: 'muted' }, 'lưu ' + age(pr.syncedAt))),
      acts));
  }
}

async function doUse(name) { if (await run(window.api.use(cur, name), `Đã chuyển sang '${name}'`)) refresh(); }
async function doLaunch(name, parallel) { if (await run(window.api.launch(cur, name, parallel), parallel ? 'Đã mở cửa sổ song song' : 'Đã chuyển tài khoản và mở cửa sổ mới')) refresh(); }
async function doRemove(name) { const r = await run(window.api.remove(cur, name)); if (r && !r.cancelled) { toast(`Đã xoá '${name}'`); refresh(); } }
async function doRename(name) {
  const li = [...document.querySelectorAll('.card')].find(c => c.querySelector('.name').textContent === name);
  const old = li.querySelector('.acts'); const inp = el('input', { type: 'text', maxlength: '64', value: name, 'aria-label': 'Tên mới' });
  const ok = el('button', { class: 'primary', onclick: async () => { if (await run(window.api.rename(cur, name, inp.value.trim()), 'Đã đổi tên')) refresh(); } }, 'Lưu tên');
  const no = el('button', { onclick: refresh }, 'Huỷ');
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') refresh(); });
  old.replaceWith(el('div', { class: 'acts' }, inp, ok, no)); inp.focus(); inp.select();
}

$('btnSave').addEventListener('click', async () => {
  const n = $('newName').value.trim(); if (!n) { toast('Nhập tên để lưu', true); $('newName').focus(); return; }
  if (await run(window.api.save(cur, n), `Đã lưu '${n}'`)) { $('newName').value = ''; refresh(); }
});
$('newName').addEventListener('keydown', e => { if (e.key === 'Enter') $('btnSave').click(); });
$('btnSync').addEventListener('click', async () => {
  const r = await run(window.api.sync(cur)); if (!r) return;
  toast(r.action === 'updated' ? `Đã cập nhật token cho '${r.name}'` : r.action === 'created' ? `Tài khoản mới: đã tạo profile '${r.name}'` : 'Không có gì để lưu'); refresh();
});
$('btnExport').addEventListener('click', async () => { const r = await run(window.api.uiExport()); if (r && !r.cancelled) toast(`Đã xuất ${r.count} file ra ${r.file}`); });
$('btnImport').addEventListener('click', async () => { const r = await run(window.api.uiImport()); if (r && !r.cancelled) toast(`Đã ghi ${r.written.length} file${r.theme ? ', theme ' + r.theme : ''}. Mở lại Claude để áp dụng.`); });

(async () => {
  const p = await run(window.api.providers()); if (!p) return;
  providers = p; await select(providers[0].id);
})();
