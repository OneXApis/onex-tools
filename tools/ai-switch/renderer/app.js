'use strict';
// Không dùng innerHTML với dữ liệu: mọi chuỗi đi qua textContent / DOM API.
const { t } = window.I18N;
const $ = id => document.getElementById(id);
let policy = { disableProviders: [], disableHealthCheck: false, lockLanguage: null, disableUpdateCheck: false, disableIssueButton: false }, settings = {}, trash = [], cswitchHook = { conflict: false }, updateInfo = null, sortMode = (() => { try { return localStorage.getItem('aisw.sort') === 'recent' ? 'recent' : 'name'; } catch { return 'name'; } })();
let providers = [], cur = null, toastTimer, token = 0, lastOverview = null, query = '', flashName = null;
const PALETTE = ['#1d4ed8', '#6d28d9', '#be185d', '#0f766e', '#b45309', '#3f6212', '#0369a1', '#86198f'];   // chữ trắng ≥ 4,5:1
const SHORT = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' };
const PROV_ICON = { claude: 'claude', codex: 'codex', gemini: 'gemini' };
const syncTab = $('btnSyncTab');   // giữ tham chiếu: id của nút được đặt lại khi vẽ thanh bên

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
const btn = (icon, text, cls, props = {}) => el('button', { type: 'button', class: 'btn ' + (cls || ''), ...props }, icon ? window.icon(icon, 16) : '', text ? el('span', {}, text) : '');

function toast(msg, err) {
  const n = $('toast'); n.textContent = ''; n.append(window.icon(err ? 'warning' : 'check', 16), ' ', msg);
  n.className = 'show' + (err ? ' err' : ''); n.setAttribute('role', err ? 'alert' : 'status');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { n.className = ''; }, err ? 8000 : 3500);
}
// Thông báo có nút hành động (ví dụ Hoàn tác); giữ lâu hơn để kịp bấm.
function toastAction(msg, label, fn) {
  const n = $('toast'); n.textContent = ''; n.append(window.icon('check', 16), ' ', msg);
  n.append(el('button', { type: 'button', class: 'btn tact', onclick: () => { n.className = ''; fn(); } }, label));
  n.className = 'show'; n.setAttribute('role', 'status');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { n.className = ''; }, 12000);
}
const errText = r => { const k = 'err.' + r.code; const s = r.code && t(k, r.params); return s && s !== k ? s : r.error; };
// Chạy một thao tác: khoá nút đang bấm, báo lỗi theo ngôn ngữ đang chọn, trả dữ liệu.
// Lỗi từ lõi Rust của tính năng mới có dạng "tiếng Việt / English": lấy đúng ngôn ngữ đang dùng.
const oneLang = s => { const i = String(s).indexOf(' / '); return i < 0 ? String(s) : window.I18N.lang === 'en' ? s.slice(i + 3) : s.slice(0, i); };
async function run(promise, okMsg, b) {
  if (b) { b.disabled = true; b.setAttribute('aria-busy', 'true'); }
  try {
    const r = await promise;
    if (!r.ok) {
      toast(errText(r), true);
      if (r.code === 'noProfile' || r.code === 'gone') setTimeout(() => { if (cur && cur !== 'ui') refresh(); }, 0);   // danh sách đã cũ (đổi tên hoặc xoá từ bên ngoài): làm mới thay vì để người dùng kẹt
      return null;
    }
    if (okMsg) toast(okMsg);
    return r.data === undefined || r.data === null ? true : r.data;   // thành công mà không có dữ liệu vẫn phải là giá trị thật, để nơi gọi làm mới danh sách
  } finally { if (b && b.isConnected) { b.disabled = false; b.removeAttribute('aria-busy'); } }
}
function age(ts) {
  if (!ts) return t('age.unknown');
  const s = Math.floor(Date.now() / 1000) - ts;
  return s < 60 ? t('age.now') : s < 3600 ? t('age.min', { n: Math.floor(s / 60) }) : s < 86400 ? t('age.hour', { n: Math.floor(s / 3600) }) : t('age.day', { n: Math.floor(s / 86400) });
}
const hue = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
const suggest = email => (String(email || 'tai-khoan').split('@')[0].replace(/[^\w.-]/g, '_').replace(/^\.+/, '') || 'tai-khoan').slice(0, 64);

// ---- Hộp xác nhận trong ứng dụng (theo theme và ngôn ngữ, Esc để huỷ) ----
function confirmBox({ title, body, lines, okLabel, danger, check }) {
  return new Promise(resolve => {
    const d = $('dlg'), ok = $('dlgOk'), cancel = $('dlgCancel');
    $('dlgTitle').textContent = title;
    const b = $('dlgBody'); b.textContent = '';
    if (body) b.append(el('p', {}, body));
    if (lines && lines.length) b.append(el('ul', {}, ...lines.map(l => el('li', {}, l))));
    $('dlgCheckRow').hidden = !check; if (check) { $('dlgCheckText').textContent = check; $('dlgCheck').checked = false; }
    ok.textContent = okLabel; ok.className = 'btn ' + (danger ? 'danger-solid' : 'pri'); cancel.textContent = t('act.cancel');
    let done = false;
    const finish = v => { if (done) return; done = true; ok.onclick = cancel.onclick = null; d.removeEventListener('close', onClose); if (d.open) d.close(); resolve(v); };
    const onClose = () => finish({ ok: false, checked: false });
    ok.onclick = () => finish({ ok: true, checked: $('dlgCheck').checked });
    cancel.onclick = () => finish({ ok: false, checked: false });
    d.addEventListener('close', onClose);
    d.showModal(); cancel.focus();
  });
}

// ---- Menu ⋯ (role=menu, mũi tên/Home/End, Esc, trả focus về nút mở) ----
let openMenuState = null;
function closeMenu(refocus) {
  if (!openMenuState) return; const { menu, opener, off } = openMenuState; openMenuState = null;
  off(); menu.remove(); opener.setAttribute('aria-expanded', 'false'); if (refocus) opener.focus();
}
function openMenu(opener, items) {
  closeMenu(false);
  const menu = el('div', { class: 'menu', role: 'menu' });
  const btns = [];
  for (const it of items) {
    if (it === '-') { menu.append(el('hr')); continue; }
    const b = el('button', { type: 'button', role: 'menuitem', class: it.danger ? 'danger' : '', tabindex: '-1', onclick: () => { closeMenu(false); it.run(); } }, window.icon(it.icon, 16), it.label);
    btns.push(b); menu.append(b);
  }
  document.body.append(menu);
  const r = opener.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
  menu.style.top = (r.bottom + 4 + h > innerHeight - 8 ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  opener.setAttribute('aria-expanded', 'true');
  const onKey = e => {
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
    else if (e.key === 'Tab') closeMenu(false);
    else if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); btns[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); btns[btns.length - 1].focus(); }
  };
  const onDown = e => { if (!menu.contains(e.target) && e.target !== opener && !opener.contains(e.target)) closeMenu(false); };
  document.addEventListener('keydown', onKey, true); document.addEventListener('mousedown', onDown, true); addEventListener('blur', () => closeMenu(false), { once: true });
  openMenuState = { menu, opener, off: () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('mousedown', onDown, true); } };
  btns[0].focus();
}

// ---- Cài đặt: giao diện sáng/tối/theo thiết bị và ngôn ngữ ----
function renderPrefs() {
  const seg = (host, items, current, onPick) => {
    host.textContent = '';
    for (const it of items) host.append(el('button', { type: 'button', role: 'radio', 'aria-checked': String(current === it.id), tabindex: current === it.id ? '0' : '-1', onclick: () => onPick(it.id) }, it.text));
  };
  seg($('segTheme'), [{ id: 'auto', text: t('theme.auto') }, { id: 'light', text: t('theme.light') }, { id: 'dark', text: t('theme.dark') }], window.I18N.theme, id => { window.I18N.setTheme(id); renderPrefs(); });
  seg($('segLang'), [{ id: 'vi', text: 'Tiếng Việt' }, { id: 'en', text: 'English' }], window.I18N.lang, id => { window.I18N.setLang(id); relabel(); });
}
function keyNav(host, vertical) {
  host.addEventListener('keydown', e => {
    const bs = [...host.querySelectorAll('button')], i = bs.indexOf(document.activeElement); if (i < 0) return;
    const nx = vertical ? 'ArrowDown' : 'ArrowRight', pv = vertical ? 'ArrowUp' : 'ArrowLeft';
    const to = e.key === nx ? (i + 1) % bs.length : e.key === pv ? (i - 1 + bs.length) % bs.length : e.key === 'Home' ? 0 : e.key === 'End' ? bs.length - 1 : -1;
    if (to >= 0) { e.preventDefault(); bs[to].focus(); bs[to].click(); setTimeout(() => host.querySelectorAll('button')[to] && host.querySelectorAll('button')[to].focus(), 0); }
  });
}
keyNav($('segTheme')); keyNav($('segLang')); keyNav($('tabs'), true);
function fillSettings() {
  $('setUpdate').checked = !!settings.updateCheck && !policy.disableUpdateCheck; $('setUpdate').disabled = policy.disableUpdateCheck;
  $('setTray').checked = !!settings.tray; $('setNotify').checked = settings.notify !== false;
  $('rowBoot').hidden = $('bootHelp').hidden = settings.autostart === undefined; $('setBoot').checked = !!settings.autostart;
  $('rowReport').hidden = $('reportHelp').hidden = policy.disableIssueButton;
  $('rowLang').hidden = !!policy.lockLanguage;
  $('policyNote').hidden = !(policy.disableProviders.length || policy.disableHealthCheck || policy.lockLanguage || policy.disableUpdateCheck || policy.disableIssueButton);
}
// Mở ẩn cần có khay: bật cái này thì bật khay, tắt khay thì tắt cái này (thấy ngay trước khi bấm Lưu).
$('setBoot').addEventListener('change', () => { if ($('setBoot').checked) $('setTray').checked = true; });
$('setTray').addEventListener('change', () => { if (!$('setTray').checked) $('setBoot').checked = false; });
$('setSave').addEventListener('click', async e => {
  const r = await run(window.api.settingsSet({ updateCheck: $('setUpdate').checked, tray: $('setTray').checked, notify: $('setNotify').checked, ...($('rowBoot').hidden ? {} : { autostart: $('setBoot').checked }) }), t('toast.setSaved'), e.currentTarget);
  if (r) { settings = r; checkForUpdate(); $('dlgSet').close(); }   // lưu xong thì đóng hộp thoại; thông báo "Đã lưu cài đặt" vẫn hiện, tiêu điểm trả về nút Cài đặt
});
let liveOn = false;
async function fillLive() {
  const r = await window.api.liveStatus(); liveOn = !!(r.ok && r.data.installed);
  $('liveState').textContent = t(liveOn ? 'set.live.is' : 'set.live.isnt'); $('btnLive').textContent = t(liveOn ? 'set.live.off' : 'set.live.on'); $('btnLive').setAttribute('aria-label', $('btnLive').textContent + ': ' + t('set.live'));
}
$('btnLive').addEventListener('click', async e => { if (await run(window.api.liveSet(!liveOn), t(liveOn ? 'toast.liveOff' : 'toast.liveOn'), e.currentTarget)) fillLive(); });
let hookOn = false;
async function fillAuto() {
  const r = await window.api.autoStatus(); hookOn = !!(r.ok && r.data.installed);
  $('autoState').textContent = hookOn ? t('set.auto.on') : t('set.auto.off'); $('btnAuto').textContent = hookOn ? t('set.auto.remove') : t('set.auto.install');
}
$('btnAuto').addEventListener('click', async e => { if (await run(window.api.autoHook(!hookOn), t(hookOn ? 'toast.hookOff' : 'toast.hookOn'), e.currentTarget)) fillAuto(); });
$('btnReport').addEventListener('click', async e => { if (await run(window.api.reportIssue(), t('toast.reported'), e.currentTarget)) $('dlgSet').close(); });
$('btnSettings').addEventListener('click', async () => {
  const s = await window.api.settingsGet(); if (s.ok) settings = s.data; fillSettings();
  renderPrefs(); fillAuto(); fillLive(); $('dlgSet').showModal(); $('setClose').focus();
  const v = await window.api.appInfo(); if (v.ok) $('appVersion').textContent = v.data.version + (v.data.packaged ? '' : ' (dev)');
});
// ---- Báo cáo chẩn đoán: đã che dữ liệu nhạy cảm ở phía tiến trình chính; người dùng đọc lại rồi sao chép hoặc lưu ----
$('btnDiag').addEventListener('click', async e => {
  const d = await run(window.api.diagnostics(), '', e.currentTarget); if (!d) return;
  $('dlgSet').close(); $('diagText').textContent = d; $('diagCopy').textContent = ''; $('diagSave').textContent = '';
  $('diagCopy').append(window.icon('copy', 16), ' ', t('diag.copy')); $('diagSave').append(window.icon('export', 16), ' ', t('diag.save'));
  $('dlgDiag').showModal(); $('diagText').focus();
});
$('diagCopy').addEventListener('click', async () => { if (await run(window.api.copyText($('diagText').textContent), t('toast.copied'))) $('diagCopy').focus(); });
$('diagSave').addEventListener('click', async () => { const r = await run(window.api.saveText($('diagText').textContent, window.I18N.lang)); if (r && !r.cancelled) toast(t('toast.diagSaved', { file: r.file })); });
$('diagClose').addEventListener('click', () => $('dlgDiag').close());
$('dlgDiag').addEventListener('close', () => $('btnSettings').focus());
// ---- Phím tắt (không hoạt động khi đang mở hộp thoại) ----
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'n' && !$('btnAdd').hidden && !$('btnAdd').disabled) { e.preventDefault(); $('btnAdd').click(); }
  else if ((k === 'f' || k === 'k') && !$('searchWrap').hidden) { e.preventDefault(); $('q').focus(); $('q').select(); }
});
$('setClose').addEventListener('click', () => $('dlgSet').close());
$('dlgSet').addEventListener('close', () => $('btnSettings').focus());

// Đổi ngôn ngữ: dịch lại chữ tĩnh và vẽ lại phần động mà không mất trạng thái.
function relabel() {
  window.api.settingsSet({ lang: window.I18N.lang });
  window.I18N.applyStatic(); renderPrefs(); renderRail(); fillStatic();
  if (cur && cur !== 'ui') { renderOverview(); updateCompat(cur); if (loginState) rerenderLogin(); }
}

function railBtn(id, icon, label, props = {}) {
  const sel = cur === id;
  return el('button', { type: 'button', class: 'railbtn', role: 'tab', id: 'tab-' + id, 'aria-selected': String(sel), tabindex: sel ? '0' : '-1', 'aria-controls': 'panel', 'aria-label': label, onclick: () => select(id), ...props }, window.icon(icon, 22), el('span', {}, label));
}
function renderRail() {
  const nav = $('tabs'); nav.textContent = '';
  providers.forEach(p => nav.append(railBtn(p.id, PROV_ICON[p.id], SHORT[p.id] || p.label)));
  const s = syncTab; s.textContent = ''; s.append(window.icon('palette', 22), el('span', {}, t('rail.sync')));
  s.id = 'tab-ui'; s.setAttribute('aria-selected', String(cur === 'ui')); s.setAttribute('aria-label', t('tabs.sync')); s.onclick = () => select('ui');
  for(const target of document.querySelectorAll('.railbtn[aria-label]'))target.title=target.getAttribute('aria-label');
  const pj = $('btnProjects'); pj.textContent = ''; pj.append(window.icon('folder', 22), el('span', {}, t('rail.projects'))); pj.setAttribute('aria-label', t('rail.projects'));
  const g = $('btnSettings'); g.title=t('rail.settings');g.textContent = ''; g.append(window.icon('gear', 22), el('span', {}, t('rail.settings'))); g.setAttribute('aria-label', t('rail.settings'));
}

function fillStatic() {
  const prov = providers.find(x => x.id === cur);
  $('listTools').hidden=true;
  document.querySelector('.help.foot').hidden=!prov?.check || policy.disableHealthCheck;
  const h = $('hint'); h.hidden = !(prov && cur === 'gemini'); h.textContent = cur === 'gemini' ? t('hint.gemini') : '';
  $('empty1').textContent = prov ? t('empty.1', { name: prov.label }) : '';
  const pt = $('pageTitle'); pt.textContent = ''; if (prov && PROV_ICON[prov.id]) pt.append(window.icon(PROV_ICON[prov.id], 26)); pt.append(cur === 'ui' ? t('tabs.sync') : prov ? prov.label : '');
}

async function select(id) {
  stopLogin(); closeMenu(false); cur = id; lastOverview = null; query = ''; $('q').value = ''; renderRail();
  $('panel').setAttribute('aria-labelledby', 'tab-' + id);
  const ui = id === 'ui';
  $('accounts').hidden = ui; $('sync').hidden = !ui; $('btnAdd').hidden = ui; $('btnSync').hidden = ui; $('searchWrap').hidden = true; $('btnCheck').hidden = true; $('now').textContent = '';
  fillStatic();
  if (!ui) await refresh();
}

function skeleton() { const l = $('list'); l.textContent = ''; l.append(el('li', { class: 'skel', 'aria-hidden': 'true' }), el('li', { class: 'skel', 'aria-hidden': 'true' })); l.setAttribute('aria-busy', 'true'); $('empty').hidden = true; $('noMatch').hidden = true; }

// Cảnh báo khi CLI thiếu hoặc là phiên bản chưa từng thử (chỉ cảnh báo, không chặn). Chạy nền, không làm chậm danh sách.
async function updateCompat(p) {
  const prov = providers.find(x => x.id === p), cp = $('compat'); if (!prov) return;
  const r = await window.api.cliInfo(p); if (cur !== p) return;
  const cli = r.ok ? r.data : null, show = cli && (cli.state === 'missing' || (cli.tested && (cli.state === 'untested' || cli.state === 'unknown')));
  cp.hidden = !show; cp.textContent = '';
  if (show) cp.append(window.icon('warning', 16), ' ', cli.state === 'missing' ? t('compat.missing', { bin: prov.id, name: prov.label }) : cli.state === 'untested' ? t('compat.untested', { name: prov.label, version: cli.version }) : t('compat.unknown', { name: prov.label }));
}

const quotaChecks = new Map();
const quotaLabel = (vi,en) => window.I18N.lang === 'vi' ? vi : en;
const quotaAvailable = () => cur === 'codex' && window.__TAURI__ && !policy.disableHealthCheck;
const quotaAction = () => quotaLabel('Cập nhật hạn mức','Refresh usage');
function quotaMessage(profile) {
  if (!quotaAvailable()) return '';
  if (profile.plan === 'api') return quotaLabel('Khoá API không có hạn mức ChatGPT.','API keys have no ChatGPT quota.');
  const code=quotaChecks.get(profile.name)?.code;
  if (code==='pending') return quotaLabel('Đang lấy hạn mức…','Fetching usage…');
  if (code==='signin') return quotaLabel('Cần đăng nhập lại Codex.','Sign in to Codex again.');
  if (code==='mismatch') return quotaLabel('Phiên không khớp tài khoản.','Account mismatch.');
  if (code==='missing'||code==='unsupported') return quotaLabel('Kiểm tra phiên bản Codex CLI.','Check Codex CLI version.');
  if (code) return quotaLabel('Chưa cập nhật được. Thử lại trong menu ⋯.','Refresh failed. Retry in the ⋯ menu.');
  return profile.usage?'':quotaLabel('Chưa có số liệu.','No usage data yet.');
}
function quotaBars(profile) {
  const box=window.usageBars(profile.usage,profile.name,'');
  const msg=quotaMessage(profile);
  if(msg)box.append(el('span',{class:'uempty'},msg));
  return box;
}
let quotaBusy=false;
// Mỗi lần hỏi phải mở một tiến trình Codex: tài khoản đang dùng 5 phút một lần, tài khoản khác 15 phút.
const quotaEvery = x => x.active ? 300 : 900;
async function fetchCodexUsage(profiles,auto=false) {
  if(!quotaAvailable()||quotaBusy)return;
  const now=Date.now()/1000;
  const todo=profiles.filter(x=>x.plan!=='api'&&(!auto||(
    now-(quotaChecks.get(x.name)?.at||0)>=quotaEvery(x) &&
    (!x.usage?.windows?.length||x.usage.windows.some(w=>w.reset||now-w.at>=quotaEvery(x))))));
  if(!todo.length)return;
  quotaBusy=true;
  const update=()=>{
    if(!quotaAvailable()||!lastOverview)return;
    const button=$('quotaRefresh');
    if(button)button.disabled=quotaBusy;
    for(const item of lastOverview.profiles){
      const li=[...document.querySelectorAll('.acct')].find(n=>n.dataset.name===item.name);
      li?.querySelector('.usage')?.replaceWith(quotaBars(item));
    }
  };
  try {
    for(const item of todo){
      if(!quotaAvailable())break;
      const check={at:Date.now()/1000,code:'pending'};
      quotaChecks.set(item.name,check);update();
      try{
        const r=await window.api.codexLimits(item.name);
        check.code=r.ok?'':r.code||'failed';
        const shown=cur==='codex'&&lastOverview?.profiles.find(x=>x.name===item.name&&x.id===item.id);
        if(shown&&r.ok)shown.usage=r.data;
      }catch{check.code='failed';}
      update();
    }
  }finally{quotaBusy=false;update();}
}

async function refresh() {
  const p = cur, my = ++token;
  skeleton();
  const d = await run(window.api.overview(p)); if (!d || cur !== p || my !== token) return;
  const tr = await window.api.trashList(p); trash = tr.ok ? tr.data : [];
  if (p === 'claude') { const ev = await window.api.envCheck(); cswitchHook = ev.ok ? ev.data.cswitchHook : { conflict: false }; }
  if (cur !== p || my !== token) return;
  lastOverview = d; renderOverview(); updateCompat(p);
  if(p==='codex')void fetchCodexUsage(d.profiles,true);
}

// Cập nhật trực tiếp: 5 giây một lần đọc lại số liệu trên máy. Chỉ thay thanh usage; tài khoản đang dùng hoặc nhãn hết limit đổi thì vẽ lại danh sách (trừ khi đang mở menu, hộp thoại hay sửa tên).
const liveSig = l => l.map(x => [x.name, !!x.active, !!x.inUse, x.limited != null, !!x.useFirst].join('|')).sort().join(',');
async function tick() {
  const p = cur; if (document.hidden || !lastOverview || !p || p === 'ui') return;
  const r = await window.api.quick(); if (!r.ok || cur !== p || !lastOverview) return;
  const now = (r.data.providers.find(x => x.id === p) || {}).profiles; if (!now) return;
  if (liveSig(now) !== liveSig(lastOverview.profiles)) { if (!document.querySelector('.menu, dialog[open], .acct input') && !document.querySelector('#list[aria-busy]')) refresh(); return; }
  for (const x of now) {
    const old = lastOverview.profiles.find(y => y.name === x.name); if (old) old.usage = x.usage;
    const li = [...document.querySelectorAll('.acct')].find(n => n.dataset.name === x.name), u = li && li.querySelector('.usage'); if (u) u.replaceWith(quotaBars(x));
  }
}
setInterval(tick, 5000);
setInterval(()=>{if(!document.hidden&&quotaAvailable()&&lastOverview)void fetchCodexUsage(lastOverview.profiles,true);},60000);

// Gom các profile cùng một tài khoản thành một dòng: giữ bản đang dùng, nếu không thì bản lưu mới nhất.
function groupProfiles(profiles) {
  const groups = new Map();
  for (const pr of profiles) { const k = pr.id || ('n:' + pr.name); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(pr); }
  return [...groups.values()].map(g => {
    const sorted = g.slice().sort((a, b) => (b.active - a.active) || (b.syncedAt - a.syncedAt) || a.name.localeCompare(b.name));
    return { main: sorted[0], also: sorted.slice(1).map(x => x.name) };
  });
}
const state = g => (g.main.health && g.main.health.state) || 'ok';

function renderOverview() {
  const d = lastOverview, p = cur, prov = providers.find(x => x.id === p); if (!d || !prov) return;
  $('list').removeAttribute('aria-busy');
  const now = $('now'); now.textContent = ''; now.className = 'now' + (d.current ? ' on' : '');
  now.append(el('span', { class: 'dot', 'aria-hidden': 'true' }),
    d.current ? el('span', {title:t('now.label')+' · '+d.current.email},el('span',{class:'sr'},t('now.label')),el('b',{},d.current.email))
              : el('span', {}, t('now.none', { label: prov.label })));
  const w = $('warn'); w.hidden = !d.claudeRunning; w.textContent = '';
  if (d.claudeRunning) w.append(window.icon('warning', 16), ' ', t('warn.claude'));
  $('btnSync').disabled = !d.current; $('btnSync').hidden = !!prov.managed; $('btnCheck').hidden = !prov.check || !d.profiles.length;

  const groups = groupProfiles(d.profiles);
  const relogin = groups.filter(g => state(g) === 'relogin').length, check = groups.filter(g => state(g) === 'check').length;
  const dupCount = groups.reduce((n, g) => n + g.also.length, 0);
  const bn = $('banners'); bn.textContent = '';
  $('quotaSlot').replaceChildren();
  $('listTools').hidden=!groups.length;
  if(quotaAvailable()&&groups.length){
    const reload=btn('refresh',quotaAction(),'ghost',{id:'quotaRefresh',onclick:()=>fetchCodexUsage(d.profiles)});
    reload.disabled=quotaBusy;
    reload.title=quotaLabel('Cập nhật mọi tài khoản, không gửi prompt.','Refresh all accounts without sending a prompt.');
    $('quotaSlot').append(reload);
  }
  if (relogin || check || dupCount) {
    const chips = el('div', { class: 'chips' });
    if (relogin) chips.append(el('span', { class: 'chip bad' }, el('span', { class: 'd' }), t('health.chip.relogin', { n: relogin })));
    if (check) chips.append(el('span', { class: 'chip warn' }, el('span', { class: 'd' }), t('health.chip.check', { n: check })));
    if (dupCount) chips.append(el('span', { class: 'chip' }, t('dups.chip', { n: dupCount })));
    bn.append(el('div', { class: 'banner', role: 'status' }, chips, dupCount ? btn('trash', t('dups.btn'), 'ghost', { onclick: e => doDedupe(e.currentTarget) }) : ''));
  }
  const adv = window.limitAdvice(d.profiles);
  if (adv) {
    const { act, next: nx } = adv;
    bn.append(el('div', { class: 'banner', role: 'status' }, window.icon('warning', 18), el('span', { class: 'txt' }, nx ? t('limit.banner', { name: act.name, next: nx.name }) : t('limit.banner.none', { name: act.name })),
      nx ? (prov.managed ? btn('play', t('limit.open', { next: nx.name }), '', { onclick: e => doLaunch(nx.name, true, e.currentTarget) }) : btn('switch', t('limit.switch', { next: nx.name }), '', { onclick: e => doUse(nx.name, e.currentTarget) })) : ''));
  }
  if (p === 'claude' && cswitchHook.conflict) bn.append(el('div', { class: 'banner', role: 'status' }, window.icon('warning', 18), el('span', { class: 'txt' }, t('cswitch.warn', { events: (cswitchHook.events || []).join(', ') }))));
  if (updateInfo && updateInfo.state === 'available') bn.append(el('div', { class: 'banner', role: 'status' }, window.icon('import', 18), el('span', { class: 'txt' }, t('update.avail', { version: updateInfo.version })), btn('', t('update.get'), '', { onclick: () => window.api.openRelease(updateInfo.url) })));
  if (trash.length) {
    const tb = btn('refresh', t('trash.btn'), 'ghost', { 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
    tb.addEventListener('click', () => openMenu(tb, trash.map(x => ({ icon: 'refresh', label: t('trash.item', { name: x.label || x.name, age: age(x.at) }), run: () => doRestore(x) }))));
    bn.append(el('div', { class: 'banner restore', role: 'status' }, el('span', { class: 'chips' }, el('span', { class: 'chip' }, t('trash.chip', { n: trash.length }))), tb, el('p', { class: 'help' }, t('trash.note', { min: 30 }))));
  }
  if (prov.managed) bn.append(el('p', { class: 'help', role: 'note' }, t('managed.note')));
  if (d.current && !d.profiles.some(x => x.active)) bn.append(unsavedBox(d.current));

  const rank = g => g.main.active ? 0 : g.main.pinned ? 1 : state(g) === 'relogin' ? 2 : state(g) === 'check' ? 3 : 4;
  groups.sort((x, y) => rank(x) - rank(y) || (sortMode === 'recent' ? (y.main.lastUsed || 0) - (x.main.lastUsed || 0) : 0) || x.main.name.localeCompare(y.main.name));
  $('btnSort').hidden = groups.length < 2; $('btnCheck').hidden = $('btnCheck').hidden || policy.disableHealthCheck; $('btnSort').textContent = t('sort.' + sortMode); $('btnSort').setAttribute('aria-label', t('sort.aria.' + sortMode));
  $('searchWrap').hidden = groups.length < 2;
  $('btnSort').prepend(window.icon('sort',16));
  $('listTools').hidden=groups.length<2 && $('btnCheck').hidden && !$('quotaRefresh');
  window.refreshRotation?.();
  const q = query.trim().toLowerCase();
  const shown = q ? groups.filter(g => (g.main.name + ' ' + (g.main.email || '') + ' ' + (g.main.label || '') + ' ' + (g.main.note || '')).toLowerCase().includes(q)) : groups;
  const list = $('list'); list.textContent = '';
  $('empty').hidden = groups.length > 0;
  const nm = $('noMatch'); nm.hidden = !(q && groups.length && !shown.length); nm.textContent = nm.hidden ? '' : t('search.none', { q: query.trim() });
  for (const g of shown) list.append(row(g, prov));
  if (flashName) { const f = list.querySelector('.acct[data-name="' + CSS.escape(flashName) + '"]'); flashName = null; if (f) { f.classList.add('flash'); f.scrollIntoView({ block: 'nearest' }); } }
}
$('q').addEventListener('input', e => { query = e.target.value; renderOverview(); });

function unsavedBox(cu) {
  const inp = el('input', { id: 'newName', type: 'text', maxlength: '64', value: suggest(cu.email), autocomplete: 'off', spellcheck: 'false', 'aria-label': t('save.placeholder'), 'aria-describedby': 'nameHelp' });
  const err = el('p', { class: 'err', id: 'nameErr', role: 'alert', hidden: true });
  const save = btn('save', t('save.btn'), 'pri', { onclick: async e => {
    const n = inp.value.trim();
    if (!n) { err.textContent = t('save.needname'); err.hidden = false; inp.setAttribute('aria-invalid', 'true'); inp.focus(); return; }
    err.hidden = true; inp.removeAttribute('aria-invalid');
    if (await run(window.api.save(cur, n), t('toast.saved', { name: n }), e.currentTarget)) refresh();
  } });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') save.click(); });
  return el('div', { class: 'banner' }, window.icon('user', 18), el('span', { class: 'txt' }, t('unsaved.text', { email: cu.email })),
    el('div', { class: 'bar' }, inp, save), el('p', { class: 'help', id: 'nameHelp' }, t('save.help.name')), err);
}

// CSP chặn thuộc tính style: đặt màu bằng CSSOM (el.style) thì được phép.
function avatar(pr, initial) { const n = el('div', { class: 'avatar', 'aria-hidden': 'true' }, initial); n.style.background = hue(pr.email || pr.name); return n; }

function checkLine(ck) {
  if (!ck || ck.state === 'relogin') return '';   // trạng thái từ chối đã hiện ở dòng lý do
  const result = ck.state === 'unknown' ? t('check.result.unknown', { why: t('check.why.' + ck.reason) }) : t('check.result.' + ck.state);
  return el('div', { class: 'reason ' + ({ ok: 'ok', limited: 'warn' }[ck.state] || 'mute') }, t('check.line', { age: age(ck.at), result }));
}

function row({ main: pr, also }, prov) {
  const h = pr.health || { state: 'ok' }, needs = h.state === 'relogin', stale = h.state === 'check';
  const chips = [];
  if (pr.pinned) chips.push(el('span', { class: 'chip' }, t('chip.pinned')));
  if (pr.label) chips.push(el('span', { class: 'chip' }, pr.label));
  if (pr.active) chips.push(el('span', { class: 'chip ok' }, window.icon('check', 12), t('card.badge')));
  if (pr.limited != null) chips.push(el('span', { class: 'chip warn' }, el('span', { class: 'd' }), t('limit.chip', { n: pr.limited })));
  if (pr.useFirst) chips.push(el('span', { class: 'chip ok' }, t('usage.first')));
  if (needs) chips.push(el('span', { class: 'chip bad' }, el('span', { class: 'd' }), t('health.relogin')));
  if (stale) chips.push(el('span', { class: 'chip warn' }, el('span', { class: 'd' }), t(h.reason === 'expiring' ? 'health.expiring' : 'health.check')));
  const meta = [pr.email, pr.plan ? t('card.plan', { plan: pr.plan }) : '', t('card.saved', { age: age(pr.syncedAt) }), pr.lastUsed ? t('card.used', { age: age(pr.lastUsed) }) : '', pr.note || '', pr.dir || '', h.state === 'ok' && h.days != null ? t('card.expires', { days: h.days }) : '', also.length ? t('card.also', { names: also.join(', ') }) : ''].filter(Boolean).join(' · ');
  const more = el('button', { type: 'button', class: 'btn ghost sq', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': t('menu.more', { name: pr.name }) }, window.icon('more', 18));
  more.addEventListener('click', () => {
    if (more.getAttribute('aria-expanded') === 'true') { closeMenu(true); return; }
    const items = [];
    if (!needs) items.push({ icon: 'play', label: prov.managed ? t('act.open', { label: prov.label }) : t('act.launch', { label: prov.label }), run: () => doLaunch(pr.name, !!prov.managed, more) });
    if (!needs && prov.parallel && !prov.managed) items.push({ icon: 'parallel', label: t('act.parallel'), run: () => doLaunch(pr.name, true, more) });
    if (!needs) items.push({ icon: 'folder', label: t('menu.launchIn'), run: () => doLaunchIn(pr.name, more) });
    if (!needs && prov.parallel && window.newProjectFor) items.push({ icon: 'plus', label: t('menu.project'), run: () => window.newProjectFor(prov.id, pr.name) });
    if(quotaAvailable()&&pr.plan!=='api')items.push({icon:'chart',label:quotaAction(),run:()=>fetchCodexUsage([pr])});
    items.push('-');
    if (prov.check && !needs && !policy.disableHealthCheck) items.push({ icon: 'refresh', label: t('menu.check'), run: () => doCheck(pr.name, more) });
    if (stale) items.push({ icon: 'user', label: t('act.relogin'), run: () => startLogin(more, pr) });
    items.push({ icon: 'warning', label: pr.limited != null ? t('limit.unmark') : t('limit.mark'), run: () => doLimit(pr, more) });
    items.push('-', { icon: 'edit', label: t('menu.meta'), run: () => doMeta(pr, more) }, { icon: 'pin', label: pr.pinned ? t('menu.unpin') : t('menu.pin'), run: () => doPin(pr) });
    items.push({ icon: 'edit', label: t('act.rename'), run: () => doRename(pr.name, more.closest('.acct')) }, '-', { icon: 'trash', label: t('act.delete'), danger: true, run: () => doRemove(pr.name, more) });
    openMenu(more, items);
  });
  const quickOpen = !needs && prov.parallel && !prov.managed ? btn('parallel','','ghost sq',{
    title:t('act.parallel'),'aria-label':t('act.parallel')+' · '+pr.name,
    onclick:e=>doLaunch(pr.name,true,e.currentTarget)
  }) : '';
  const primary = needs ? btn('user', t('act.relogin'), 'pri', { onclick: e => startLogin(e.currentTarget, pr) })
                        : prov.managed ? btn('play', t('act.open', { label: prov.label }), '', { onclick: e => doLaunch(pr.name, true, e.currentTarget) })
                        : pr.active ? '' : btn('switch', t('act.switch'), '', { onclick: e => doUse(pr.name, e.currentTarget) });
  return el('li', { class: 'acct' + (pr.active ? ' active' : '') + (needs ? ' st-bad' : '') + (stale ? ' st-warn' : ''), 'data-name': pr.name },
    avatar(pr, (pr.email || pr.name).trim()[0].toUpperCase()),
    el('div', { class: 'info' }, el('div', { class: 'title' }, el('span', { class: 'name' }, pr.name), ...chips), el('div', { class: 'meta' }, meta), quotaBars(pr), pr.useFirst ? el('div', { class: 'help why' }, t('usage.first.why')) : '',
      needs || stale ? el('div', { class: 'reason ' + (needs ? 'bad' : 'warn') }, t('health.reason.' + h.reason, { days: h.days })) : '',
      checkLine(pr.check)),
    el('div', { class: 'rowacts' + (primary ? '' : ' solo') }, primary, quickOpen, more));
}

function progress(msg) { clearTimeout(toastTimer); const n = $('toast'); n.textContent = ''; n.append(window.icon('refresh', 16), ' ', msg); n.className = 'show'; n.setAttribute('role', 'status'); }
const resultText = r => r.state === 'unknown' ? t('check.result.unknown', { why: t('check.why.' + r.reason) }) : t('check.result.' + r.state);
async function doCheck(name, opener) {
  progress(t('check.running', { name, i: 1, n: 1 }));
  const r = await run(window.api.healthCheck(cur, name), '', opener);
  if (r) toast(t('toast.checked', { name, result: resultText(r) }), r.state === 'relogin'); else $('toast').className = '';
  refresh();
}
async function doCheckAll(b) {
  const p = cur;
  const targets = groupProfiles(lastOverview.profiles).filter(g => !(g.main.health && g.main.health.state === 'relogin' && g.main.health.reason !== 'rejected')).map(g => g.main.name);
  if (!targets.length) return;
  const c = await confirmBox({ title: t('check.confirm.title', { n: targets.length }), body: t('check.confirm.body'), lines: targets, okLabel: t('check.all') });
  if (!c.ok) { b.focus(); return; }
  b.disabled = true; let ok = 0, bad = 0, other = 0;
  for (let i = 0; i < targets.length && cur === p; i++) {
    progress(t('check.running', { name: targets[i], i: i + 1, n: targets.length }));
    const r = await run(window.api.healthCheck(p, targets[i]));
    if (!r) { other++; continue; }
    if (r.state === 'ok') ok++; else if (r.state === 'relogin') bad++; else other++;
  }
  b.disabled = false; toast(t('check.done', { n: targets.length, ok, bad, other }), bad > 0); refresh();
}
$('btnCheck').prepend(window.icon('check', 16));
$('btnCheck').addEventListener('click', e => doCheckAll(e.currentTarget));

async function doLimit(pr, b) { if (await run(window.api.limitSet(cur, pr.name, pr.limited == null), t(pr.limited == null ? 'toast.limitMarked' : 'toast.limitCleared', { name: pr.name }), b)) refresh(); }
async function doUse(name, b) { if (await run(window.api.use(cur, name), t('toast.switched', { name }), b)) refresh(); }
async function doLaunch(name, parallel, b, dir) { if (await run(window.api.launch(cur, name, parallel, dir), dir ? t('toast.launchedIn', { dir }) : t(parallel ? 'toast.parallel' : 'toast.launched'), b)) refresh(); }
async function doLaunchIn(name, b) { const r = await run(window.api.pickFolder(window.I18N.lang)); if (r && !r.cancelled) doLaunch(name, false, b, r.dir); }
async function doPin(pr) { if (await run(window.api.metaSet(cur, pr.name, { pinned: !pr.pinned }))) refresh(); }
async function doRestore(x) { if (await run(window.api.trashRestore(cur, x.id), t('toast.restored', { name: x.name }))) { flashName = x.name; refresh(); } }
// Hộp nhãn / ghi chú / thư mục làm việc mặc định.
function doMeta(pr, opener) {
  const d = $('dlgMeta'); let dir = pr.dir || '';
  $('metaTitle').textContent = t('meta.title', { name: pr.name }); $('metaLabel').value = pr.label || ''; $('metaNote').value = pr.note || '';
  const showDir = () => { $('metaDir').textContent = dir || t('meta.dir.none'); $('metaClear').disabled = !dir; };
  $('metaPick').textContent = t('meta.dir.pick'); $('metaClear').textContent = t('meta.dir.clear'); $('metaCancel').textContent = t('act.cancel'); $('metaSave').textContent = t('meta.save'); showDir();
  $('metaPick').onclick = async () => { const r = await run(window.api.pickFolder(window.I18N.lang)); if (r && !r.cancelled) { dir = r.dir; showDir(); } };
  $('metaClear').onclick = () => { dir = ''; showDir(); };
  $('metaCancel').onclick = () => d.close();
  $('metaSave').onclick = async e => {
    if (await run(window.api.metaSet(cur, pr.name, { label: $('metaLabel').value, note: $('metaNote').value, dir }), t('toast.metaSaved'), e.currentTarget)) { d.close(); flashName = pr.name; refresh(); }
  };
  d.onclose = () => { if (opener && opener.isConnected) opener.focus(); };
  d.showModal(); $('metaLabel').focus();
}
$('btnSort').addEventListener('click', () => { sortMode = sortMode === 'recent' ? 'name' : 'recent'; try { localStorage.setItem('aisw.sort', sortMode); } catch { /* bỏ qua */ } renderOverview(); });
async function doRemove(name, opener) {
  const c = await confirmBox({ title: t('del.title', { name }), body: t('del.body'), okLabel: t('act.delete'), danger: true });
  if (!c.ok) { opener.focus(); return; }
  const p = cur;
  if (await run(window.api.remove(p, name))) {
    await refresh();
    const item = trash.find(x => x.name === name);
    if (item) toastAction(t('toast.removedUndo', { name, min: 30 }), t('act.undo'), () => doRestore(item)); else toast(t('toast.removed', { name }));
  }
}
async function doDedupe(b) {
  const plan = await run(window.api.dedupePlan(cur)); if (!plan || !plan.length) return;
  const n = plan.reduce((a, g) => a + g.remove.length, 0);
  const c = await confirmBox({ title: t('dups.title', { n }), body: t('dups.body'), lines: plan.map(g => t('dups.line', { email: g.email, keep: g.keep, remove: g.remove.join(', ') })), okLabel: t('dups.btn'), danger: true });
  if (!c.ok) { b.focus(); return; }
  const r = await run(window.api.dedupe(cur), '', b); if (r) { toast(t('toast.deduped', { n: r.removed.length })); refresh(); }
}
function doRename(name, rowEl) {
  const acts = rowEl.querySelector('.rowacts');
  const inp = el('input', { type: 'text', maxlength: '64', value: name, 'aria-label': t('aria.newname', { name }), autocomplete: 'off' });
  const ok = btn('save', t('act.savename'), 'pri', { onclick: async e => { const nn = inp.value.trim(); if (await run(window.api.rename(cur, name, nn), t('toast.renamed'), e.currentTarget)) { flashName = nn; refresh(); } } });
  const no = btn('', t('act.cancel'), '', { onclick: renderOverview });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') renderOverview(); });
  acts.replaceChildren(inp, ok, no); inp.focus(); inp.select();
}

$('btnSync').prepend(window.icon('refresh', 16)); $('btnAdd').prepend(window.icon('plus', 16));
$('btnExport').prepend(window.icon('export', 16)); $('btnImport').prepend(window.icon('import', 16));
$('btnSync').addEventListener('click', async e => {
  const r = await run(window.api.sync(cur), '', e.currentTarget); if (!r) return;
  toast(r.action === 'updated' ? t('toast.updated', { name: r.name }) : r.action === 'created' ? t('toast.created', { name: r.name }) : t('toast.skipped')); refresh();
});
$('btnExport').addEventListener('click', async e => { const r = await run(window.api.uiExport(window.I18N.lang), '', e.currentTarget); if (r && !r.cancelled) toast(t('toast.exported', { n: r.count, file: r.file })); });
$('btnImport').addEventListener('click', async e => {
  const pick = await run(window.api.uiImportPick(window.I18N.lang), '', e.currentTarget); if (!pick || pick.cancelled) return;
  const c = await confirmBox({ title: t('import.title', { n: pick.files.length }), body: [pick.theme ? t('import.theme', { theme: pick.theme }) : '', t('import.backup')].filter(Boolean).join(' '), lines: pick.files, okLabel: t('act.import'), check: t('import.statusline') });
  if (!c.ok) return;
  const r = await run(window.api.uiImportApply(pick.id, c.checked)); if (r) toast(t('toast.imported', { n: r.written.length, theme: r.theme ? t('toast.themepart', { theme: r.theme }) : '' }));
});

// ---- Đăng nhập tài khoản mới / đăng nhập lại (OAuth trong trình duyệt, chạy trong thư mục tạm) ----
let loginState = null;   // { p, id, timer, view, manual, acc, relogin: {name,email}|null }
function stopLogin(cancelRemote = true) {
  if (!loginState) return;
  const s = loginState; loginState = null; clearInterval(s.timer);
  if (cancelRemote && s.id) window.api.loginCancel(s.p, s.id);
  $('login').textContent = ''; $('loginWrap').hidden = true; $('btnAdd').disabled = false;
}
function loginPanel(...kids) { const l = $('login'); l.textContent = ''; l.append(...kids); $('loginWrap').hidden = false; }
function rerenderLogin() { const s = loginState; if (s) { if (s.remote) showRemote(); else showWaiting(s.p, s.manual, s.relogin); } }
function showWaiting(p, manual, relogin) {
  const prov = providers.find(x => x.id === p);
  const legacy = !!(loginState && loginState.legacy), stepKey = legacy ? 'legacy' : p;
  const heading = relogin ? t('relogin.title', { name: relogin.name }) : manual ? t('login.manual', { label: prov.label }) : null;
  loginPanel(el('h3', {}, manual && heading ? heading : el('span', {}, el('span', { class: 'spin', 'aria-hidden': 'true' }), heading ? heading + ' · ' + t('login.waiting', { label: prov.label }) : t('login.waiting', { label: prov.label }))),
    relogin ? el('p', { class: 'help' }, t('relogin.want', { email: relogin.email })) : '',
    el('ol', {}, el('li', {}, t('login.steps.' + stepKey + '.1')), el('li', {}, t('login.steps.' + stepKey + '.2'))),
    manual ? '' : el('p', { class: 'help' }, t('login.isolated')),
    p === 'claude' && !manual ? el('p', { class: 'help' }, t('login.hint.browser')) : '',
    el('div', { class: 'bar' },
      manual ? btn('check', t('login.finished'), 'pri', { onclick: async e => { const r = await run(window.api.sync(p), '', e.currentTarget); if (r) { stopLogin(false); toast(r.action === 'skipped' ? t('login.nonew') : t('toast.savedSync', { name: r.name })); refresh(); } } }) : '',
      loginState && loginState.slow && p === 'claude' && !legacy ? btn('', t('login.alt'), 'ghost', { onclick: e => startLogin(e.currentTarget, relogin ? { name: relogin.name, email: relogin.email } : null, true) }) : '',
      p === 'claude' && !manual && !legacy && !policy.disableRemoteLogin ? btn('', t('remote.btn'), 'ghost', { onclick: e => startRemote(e.currentTarget, relogin ? { name: relogin.name, email: relogin.email } : null) }) : '',
      btn('', t('act.cancel'), '', { onclick: () => stopLogin() })));
}
// ---- Đăng nhập hộ: chủ tài khoản mở liên kết ở nơi khác rồi gửi lại mã; máy này dán mã, xem email rồi mới xác nhận lưu ----
function showRemote() {
  const s = loginState; if (!s || !s.remote) return;
  const link = el('input', { type: 'text', readonly: true, value: s.url, 'aria-label': t('remote.link'), spellcheck: 'false' });
  const code = el('input', { type: 'text', id: 'remoteCode', autocomplete: 'off', spellcheck: 'false', maxlength: '600', 'aria-label': t('remote.code'), placeholder: t('remote.code') });
  const done = btn('check', t('remote.done'), 'pri', { disabled: true, onclick: e => submitRemoteCode(code.value.trim(), e.currentTarget) });
  code.addEventListener('input', () => { done.disabled = !code.value.trim() || !!s.checking; });
  code.addEventListener('keydown', e => { if (e.key === 'Enter' && !done.disabled) done.click(); });
  loginPanel(el('h3', {}, s.relogin ? t('remote.title.re', { name: s.relogin.name }) : t('remote.title')),
    el('p', { class: 'help' }, t('remote.warn')),
    el('ol', {}, el('li', {}, t('remote.s1')), el('li', {}, t('remote.s2')), el('li', {}, t('remote.s3'))),
    el('div', { class: 'bar' }, link, btn('copy', t('remote.copy'), '', { onclick: async () => { if (await run(window.api.copyLink(s.url), t('toast.linkCopied'))) { /* ok */ } } })),
    el('div', { class: 'bar' }, code, done),
    s.checking ? el('p', { class: 'help', role: 'status' }, el('span', { class: 'spin', 'aria-hidden': 'true' }), ' ', t('remote.checking')) : el('p', { class: 'help' }, t('remote.expire')),
    el('div', { class: 'bar' }, btn('', t('act.cancel'), '', { onclick: () => stopLogin() })));
  if (!s.checking) code.focus();
}
async function startRemote(opener, relogin) {
  const p = cur; stopLogin();
  const d = await run(window.api.loginRemoteStart(p, { email: relogin ? relogin.email : '' }), '', opener); if (!d || cur !== p) return;
  $('btnAdd').disabled = true;
  loginState = { p, id: d.id, remote: true, url: d.url, manual: false, timer: null, relogin: relogin ? { name: relogin.name, email: relogin.email } : null, legacy: false, slow: false, checking: false };
  showRemote();
}
async function submitRemoteCode(code, b) {
  const s = loginState; if (!s || !s.remote || !code) return;
  const sent = await run(window.api.loginRemoteCode(s.p, s.id, code), '', b); if (!sent) return;   // mã sai định dạng: giữ nguyên ô nhập để sửa
  s.checking = true; showRemote();
  let ticks = 0;
  s.timer = setInterval(async () => {
    if (loginState !== s) { clearInterval(s.timer); return; }
    if (++ticks > 40) { stopLogin(); toast(t('remote.timeout'), true); return; }   // khoảng 60 giây
    const st = await window.api.loginStatus(s.p, s.id);
    if (!(st.ok && st.data && loginState === s)) return;
    clearInterval(s.timer);
    const c = await confirmBox({ title: t('remote.confirm.title', { email: st.data.email }), body: t('remote.confirm.body'), okLabel: t('remote.confirm.ok') });
    if (!c.ok) { stopLogin(); return; }
    const taken = (lastOverview ? lastOverview.profiles : []).map(x => x.name.toLowerCase());
    let name = s.relogin ? s.relogin.name : suggest(st.data.email), i = 2; const base = name.slice(0, 60);
    if (!s.relogin) while (taken.includes(name.toLowerCase())) name = base + '-' + i++;
    const r = await run(window.api.loginSave(s.p, s.id, name, !!s.relogin));
    stopLogin(!r); if (r) { flashName = r.name; toast(s.relogin ? t('toast.relogged', { name }) : t('login.autosaved', { name: r.name, email: r.email })); refresh(); }
  }, 1500);
}
// Một lần bấm: mở trình duyệt tới trang đăng nhập (điền sẵn email nếu đăng nhập lại), tự nhận ra, tự lưu với tên gợi ý không trùng.
async function startLogin(opener, relogin, legacy) {
  const p = cur; stopLogin();
  const d = await run(window.api.loginStart(p, { email: relogin ? relogin.email : '', legacy: !!legacy }), '', opener); if (!d || cur !== p) return;
  $('btnAdd').disabled = true;
  const rl = relogin ? { name: relogin.name, email: relogin.email } : null;
  loginState = { p, id: d.id, manual: d.manual, timer: null, relogin: rl, legacy: !!legacy, slow: false }; showWaiting(p, d.manual, rl);
  if (d.manual) return;
  let ticks = 0;
  loginState.timer = setInterval(async () => {
    if (!loginState || loginState.id !== d.id) return;
    if (++ticks > 300) { stopLogin(); toast(t('login.timeout'), true); return; }
    if (ticks === 20 && !loginState.slow) { loginState.slow = true; rerenderLogin(); }   // sau ~40 giây mới gợi ý cách khác
    const s = await window.api.loginStatus(p, d.id);
    if (!(s.ok && s.data && loginState && loginState.id === d.id)) return;
    clearInterval(loginState.timer);
    if (rl) {   // đăng nhập lại: ghi đè đúng profile, từ chối nếu nhầm tài khoản
      const r = await run(window.api.loginSave(p, d.id, rl.name, true));
      stopLogin(!r); if (r) { flashName = rl.name; toast(t('toast.relogged', { name: rl.name })); refresh(); }
      return;
    }
    // tài khoản mới: tự lưu với tên gợi ý không trùng, không hỏi thêm
    const taken = (lastOverview ? lastOverview.profiles : []).map(x => x.name.toLowerCase());
    let name = suggest(s.data.email), i = 2; const base = name.slice(0, 60); while (taken.includes(name.toLowerCase())) name = base + '-' + i++;
    const r = await run(window.api.loginSave(p, d.id, name));
    stopLogin(!r); if (r) { flashName = r.name; toast(t('login.autosaved', { name: r.name, email: r.email })); refresh(); }
  }, 2000);
}
$('btnAdd').addEventListener('click', e => startLogin(e.currentTarget, null, false));

// Báo bản mới: chỉ khi người dùng đã bật và công ty không tắt; chạy nền, không chặn giao diện.
async function checkForUpdate() {
  const r = await window.api.updateCheck(); updateInfo = r.ok ? r.data : null;
  if (cur && cur !== 'ui' && lastOverview) renderOverview();
}
// ---- Khởi động ----
(async () => {
  window.I18N.applyStatic(); renderPrefs();
  const po = await window.api.policy(); if (po.ok) policy = po.data;
  if (policy.lockLanguage && window.I18N.lang !== policy.lockLanguage) { window.I18N.setLang(policy.lockLanguage); window.I18N.applyStatic(); renderPrefs(); }
  const st = await window.api.settingsGet(); if (st.ok) settings = st.data;
  window.api.settingsSet({ lang: window.I18N.lang });
  window.api.onRefresh(() => { if (cur && cur !== 'ui') refresh(); });
  window.api.onRelogin(async (p, name) => {   // bấm Đăng nhập lại ở khay: tới đúng tài khoản rồi bắt đầu luôn
    if (document.querySelector('dialog[open]') || loginState || !providers.some(x => x.id === p)) return;
    await select(p); const pr = lastOverview && lastOverview.profiles.find(x => x.name === name); if (pr) startLogin(null, pr);
  });
  const p = await run(window.api.providers()); if (!p) return;
  providers = p; await select(providers[0].id);
  checkForUpdate();
})();
