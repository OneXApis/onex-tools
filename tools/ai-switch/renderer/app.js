'use strict';
// Không dùng innerHTML với dữ liệu: mọi chuỗi đi qua textContent / DOM API.
const $ = id => document.getElementById(id);
let providers = [], cur = null, toastTimer, token = 0;

const HINT = {
  claude: 'Mở song song chạy tài khoản này trong cửa sổ riêng, không đổi tài khoản chính của máy.',
  codex: 'Mở song song chạy tài khoản này trong cửa sổ riêng, không đổi tài khoản chính của máy.',
  gemini: 'Gemini CLI chưa hỗ trợ mở song song: mỗi lần chỉ dùng một tài khoản, hãy thoát hết phiên Gemini trước khi chuyển.',
};
const CLI = { claude: 'Claude Code (lệnh claude)', codex: 'Codex (lệnh codex login)', gemini: 'Gemini CLI (lệnh gemini)' };
const PALETTE = ['#2563eb', '#7c3aed', '#db2777', '#0d9488', '#c2410c', '#4d7c0f', '#0369a1', '#a21caf'];

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const c of kids) if (c !== '' && c != null) n.append(c);
  return n;
}
const withIcon = (name, text, cls, props = {}) => el('button', { type: 'button', class: cls || '', ...props }, window.icon(name, 16), ' ', text);

function toast(msg, err) {
  const t = $('toast'); t.textContent = ''; t.append(window.icon(err ? 'warning' : 'check', 16), ' ', msg);
  t.className = 'show' + (err ? ' err' : ''); t.setAttribute('role', err ? 'alert' : 'status');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, err ? 8000 : 3500);
}
// Chạy một thao tác: khoá nút đang bấm, báo lỗi dễ hiểu, trả dữ liệu.
async function run(promise, okMsg, btn) {
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
  try {
    const r = await promise;
    if (!r.ok) { toast(r.error, true); return null; }
    if (okMsg) toast(okMsg);
    return r.data;
  } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); } }
}
const age = ts => { if (!ts) return 'chưa rõ'; const s = Math.floor(Date.now() / 1000) - ts; return s < 60 ? 'vừa xong' : s < 3600 ? Math.floor(s / 60) + ' phút trước' : s < 86400 ? Math.floor(s / 3600) + ' giờ trước' : Math.floor(s / 86400) + ' ngày trước'; };
const hue = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };

function renderTabs() {
  const nav = $('tabs'); nav.textContent = '';
  const tabs = [...providers.map(p => ({ id: p.id, label: p.label, ic: p.id })), { id: 'ui', label: 'Đồng bộ giao diện', ic: 'palette' }];
  tabs.forEach(t => {
    const sel = cur === t.id;
    nav.append(el('button', { type: 'button', role: 'tab', id: 'tab-' + t.id, 'aria-selected': String(sel), tabindex: sel ? '0' : '-1', 'aria-controls': 'panel', onclick: () => select(t.id) },
      window.icon(t.ic, 16), ' ', t.label));
  });
}
$('tabs').addEventListener('keydown', e => {
  const tabs = [...$('tabs').querySelectorAll('[role=tab]')], i = tabs.findIndex(t => t === document.activeElement);
  if (i < 0) return;
  const to = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
  if (to >= 0) { e.preventDefault(); tabs[to].focus(); tabs[to].click(); setTimeout(() => $('tab-' + cur) && $('tab-' + cur).focus(), 0); }
});

async function select(id) {
  cur = id; renderTabs();
  $('panel').setAttribute('aria-labelledby', 'tab-' + id);
  $('accounts').hidden = id === 'ui'; $('sync').hidden = id !== 'ui';
  if (id !== 'ui') { $('hint').textContent = HINT[id] || ''; $('emptyName').textContent = CLI[id] || ''; await refresh(); }
}

function skeleton() { const l = $('list'); l.textContent = ''; l.append(el('li', { class: 'skel', 'aria-hidden': 'true' }), el('li', { class: 'skel', 'aria-hidden': 'true' })); l.setAttribute('aria-busy', 'true'); $('empty').hidden = true; }

async function refresh() {
  const p = cur, my = ++token, prov = providers.find(x => x.id === p);
  skeleton();
  const d = await run(window.api.overview(p)); if (!d || cur !== p || my !== token) return;
  $('list').removeAttribute('aria-busy');
  const now = $('now'); now.textContent = ''; now.className = 'now' + (d.current ? ' on' : '');
  now.append(el('span', { class: 'dot', 'aria-hidden': 'true' }),
    d.current ? el('span', {}, 'Đang đăng nhập: ', el('b', {}, d.current.email), d.current.plan ? ` (gói ${d.current.plan})` : '')
              : el('span', { class: 'muted' }, 'Chưa đăng nhập ' + prov.label + ' trên máy này. Hãy đăng nhập bằng công cụ dòng lệnh trước.'));
  const w = $('warn'); w.hidden = !d.claudeRunning; w.textContent = '';
  if (d.claudeRunning) w.append(window.icon('warning', 16), ' Đang có phiên Claude chạy. Nên thoát hết trước khi chuyển tài khoản, nếu không phiên đó có thể ghi đè phiên đăng nhập khi nó làm mới. Hoặc dùng "Mở song song" để không đổi tài khoản chính.');
  $('btnSave').disabled = !d.current; $('btnSync').disabled = !d.current;
  const list = $('list'); list.textContent = '';
  $('empty').hidden = d.profiles.length > 0;
  for (const pr of d.profiles) list.append(card(pr, prov));
}

// CSP chặn thuộc tính style: đặt màu bằng CSSOM (el.style) thì được phép.
function avatar(pr, initial) { const n = el('div', { class: 'avatar', 'aria-hidden': 'true' }, initial); n.style.background = hue(pr.email || pr.name); return n; }

function card(pr, prov) {
  const acts = el('div', { class: 'acts' },
    pr.active ? withIcon('check', 'Đang dùng', '', { disabled: true }) : withIcon('switch', 'Chuyển sang', 'strong', { onclick: e => doUse(pr.name, e.currentTarget) }),
    withIcon('play', 'Chuyển và mở ' + prov.label, '', { onclick: e => doLaunch(pr.name, false, e.currentTarget) }),
    prov.parallel ? withIcon('parallel', 'Mở song song', '', { onclick: e => doLaunch(pr.name, true, e.currentTarget) }) : '',
    el('span', { class: 'spacer' }),
    withIcon('edit', 'Đổi tên', '', { 'aria-label': `Đổi tên profile ${pr.name}`, onclick: e => doRename(pr.name, e.currentTarget.closest('.card')) }),
    withIcon('trash', 'Xoá', 'danger', { 'aria-label': `Xoá profile ${pr.name}`, onclick: e => doRemove(pr.name, e.currentTarget) }));
  const initial = (pr.email || pr.name).trim()[0].toUpperCase();
  return el('li', { class: 'card' + (pr.active ? ' active' : '') },
    avatar(pr, initial),
    el('div', { class: 'info' },
      el('div', { class: 'title' }, el('span', { class: 'name' }, pr.name), pr.active ? el('span', { class: 'badge' }, 'Đang dùng') : ''),
      el('div', { class: 'meta' }, [pr.email, pr.plan ? 'gói ' + pr.plan : '', 'lưu ' + age(pr.syncedAt)].filter(Boolean).join(' · '))),
    acts);
}

async function doUse(name, btn) { if (await run(window.api.use(cur, name), `Đã chuyển sang '${name}'. Mở lại công cụ để áp dụng.`, btn)) refresh(); }
async function doLaunch(name, parallel, btn) { if (await run(window.api.launch(cur, name, parallel), parallel ? 'Đã mở cửa sổ song song' : 'Đã chuyển tài khoản và mở cửa sổ mới', btn)) refresh(); }
async function doRemove(name, btn) { const r = await run(window.api.remove(cur, name), '', btn); if (r && !r.cancelled) { toast(`Đã xoá '${name}'`); refresh(); } }
function doRename(name, cardEl) {
  const old = cardEl.querySelector('.acts');
  const inp = el('input', { type: 'text', maxlength: '64', value: name, 'aria-label': `Tên mới cho profile ${name}`, autocomplete: 'off' });
  const ok = withIcon('save', 'Lưu tên', 'primary', { onclick: async e => { if (await run(window.api.rename(cur, name, inp.value.trim()), 'Đã đổi tên', e.currentTarget)) refresh(); } });
  const no = el('button', { type: 'button', onclick: refresh }, 'Huỷ');
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') refresh(); });
  old.replaceWith(el('div', { class: 'acts' }, inp, ok, no)); inp.focus(); inp.select();
}

$('btnSave').prepend(window.icon('save', 16), ' ');
$('btnSync').prepend(window.icon('refresh', 16), ' ');
$('btnExport').prepend(window.icon('export', 16), ' ');
$('btnImport').prepend(window.icon('import', 16), ' ');
document.querySelector('.logo').textContent = '';
document.querySelector('.logo').append(window.icon('switch', 18));

$('btnSave').addEventListener('click', async e => {
  const n = $('newName').value.trim();
  if (!n) { toast('Hãy nhập tên cho profile trước khi lưu.', true); $('newName').focus(); return; }
  if (await run(window.api.save(cur, n), `Đã lưu '${n}'`, e.currentTarget)) { $('newName').value = ''; refresh(); }
});
$('newName').addEventListener('keydown', e => { if (e.key === 'Enter') $('btnSave').click(); });
$('btnSync').addEventListener('click', async e => {
  const r = await run(window.api.sync(cur), '', e.currentTarget); if (!r) return;
  toast(r.action === 'updated' ? `Đã cập nhật phiên đăng nhập cho '${r.name}'` : r.action === 'created' ? `Tài khoản mới: đã tạo profile '${r.name}'` : 'Chưa có gì để lưu'); refresh();
});
$('btnExport').addEventListener('click', async e => { const r = await run(window.api.uiExport(), '', e.currentTarget); if (r && !r.cancelled) toast(`Đã xuất ${r.count} file ra ${r.file}`); });
$('btnImport').addEventListener('click', async e => { const r = await run(window.api.uiImport(), '', e.currentTarget); if (r && !r.cancelled) toast(`Đã ghi ${r.written.length} file${r.theme ? ', theme ' + r.theme : ''}. Mở lại Claude Code để áp dụng.`); });

(async () => {
  const p = await run(window.api.providers()); if (!p) return;
  providers = p; await select(providers[0].id);
})();
