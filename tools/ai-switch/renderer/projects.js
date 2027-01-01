'use strict';
// Dự án: lưu thư mục + tài khoản + tuỳ chọn để mở đúng trong một phiên riêng, không đổi tài khoản chính. Chỉ có ở bản Tauri.
// Dùng chung el, btn, $, t, toast, confirmBox, oneLang của app.js.
(() => {
  if (!window.__TAURI__) return;
  const NAMES = { claude: 'Claude Code', codex: 'Codex' };
  const dialog = el('dialog', { id: 'dlgProjects', 'aria-labelledby': 'projTitle' });
  document.body.append(dialog);
  const note = el('p', { class: 'projNote', role: 'status' });
  let state = null;

  const call = async promise => { const r = await promise; if (!r.ok) throw Error(oneLang(r.error)); return r.data; };
  // Chạy một việc của nút: khoá nút trong lúc chờ, lỗi hiện ở chân hộp thoại.
  const act = fn => async e => {
    const b = e.currentTarget; note.textContent = ''; b.disabled = true;
    try { await fn(); } catch (x) { note.textContent = x.message; note.scrollIntoView({ block: 'nearest' }); } finally { b.disabled = false; }
  };
  const load = async () => { state = await call(window.api.projects()); };
  const shell = (title, body, footer) => dialog.replaceChildren(el('header', { class: 'dhead' }, el('h2', { id: 'projTitle' }, title)), el('div', { class: 'dbody' }, ...body, note), el('div', { class: 'dfoot' }, ...footer));
  const closeBtn = () => btn('', t('proj.close'), '', { onclick: () => dialog.close() });
  const accounts = p => state.accounts.filter(x => x.provider === p);
  const extras = w => [w.model, w.standard ? 'OneX Standard' : w.skills.length ? t('proj.skills.n', { n: w.skills.length }) : '', Object.keys(w.mcp).length ? t('proj.mcp.n', { n: Object.keys(w.mcp).length }) : ''].filter(Boolean);

  function item([name, w]) {
    const acc = accounts(w.provider).find(x => x.name === w.profile), best = accounts(w.provider).find(x => x.best);
    const who = w.endpoint ? t('proj.api', { host: new URL(w.endpoint).host }) : w.profile === '@best' ? (best ? t('proj.auto.now', { name: best.name }) : t('proj.auto')) : w.profile;
    const bad = w.endpoint ? '' : w.profile === '@best' ? (best ? '' : t('proj.bad.none')) : !acc ? t('proj.bad.gone', { name: w.profile }) : acc.relogin ? t('proj.bad.relogin') : acc.limited ? t('proj.bad.limited') : '';
    return el('li', { class: 'projItem', 'data-project': name },
      el('div', { class: 'projInfo' }, el('b', {}, name), el('span', {}, [NAMES[w.provider], who, ...extras(w)].join(' · ')), el('span', { class: 'muted' }, w.dir), bad ? el('span', { class: 'projBad' }, window.icon('warning', 14), ' ', bad) : ''),
      el('div', { class: 'projActs' },
        btn('play', t('proj.open'), 'pri', { 'aria-label': t('proj.open') + ' ' + name, onclick: act(async () => { await call(window.api.projectOpen(name)); dialog.close(); toast(t('proj.opened', { name })); }) }),
        btn('edit', '', 'ghost sq', { title: t('proj.edit'), 'aria-label': t('proj.edit') + ' ' + name, onclick: () => form(name, w) })));
  }
  function list() {
    note.textContent = '';
    const rows = Object.entries(state.projects);
    if (!rows.length) return shell(t('proj.title'), [el('p', { class: 'projEmpty' }, t('proj.empty')), el('p', { class: 'help' }, t('proj.hint'))], [closeBtn(), btn('plus', t('proj.add'), 'pri', { onclick: () => form() })]);
    shell(t('proj.title'), [el('p', { class: 'help' }, t('proj.hint')), el('ul', { class: 'projList' }, ...rows.map(item))], [closeBtn(), btn('plus', t('proj.add'), '', { onclick: () => form() })]);
  }

  function form(name = '', w = {}) {
    note.textContent = ''; w = { skills: [], mcp: {}, ...w };
    const field = (label, control, help) => el('div', { class: 'projField' }, el('label', { for: control.id }, label), control, help || '');
    const input = (id, value = '', props = {}) => el('input', { id, type: 'text', value, autocomplete: 'off', spellcheck: 'false', ...props });
    const tick = (id, on, label) => { const c = el('input', { type: 'checkbox', id }); c.checked = !!on; return [c, el('label', { class: 'projTick', for: id }, c, label)]; };
    const dir = input('projDir', w.dir, { placeholder: t('proj.dir.ph') });
    const key = input('projName', name, { maxlength: '64', readonly: !!name });
    const slug = s => s.split(/[\\/]/).filter(Boolean).pop().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^a-z0-9_.-]+/gi, '-').replace(/^[^a-z0-9]+/i, '').slice(0, 64);
    const suggest = () => { if (!name && !key.dataset.own && dir.value.trim()) key.value = slug(dir.value.trim()); hints(); };
    key.addEventListener('input', () => { key.dataset.own = '1'; });
    dir.addEventListener('input', suggest);
    const browse = btn('folder', t('proj.browse'), '', { onclick: act(async () => { const r = await call(window.api.pickFolder(window.I18N.lang)); if (r && !r.cancelled) { dir.value = r.dir; suggest(); } }) });
    const tool = el('select', { id: 'projTool' }, ...state.providers.filter(p => NAMES[p]).map(p => el('option', { value: p }, NAMES[p])));
    if (w.provider) tool.value = w.provider;
    const acc = el('select', { id: 'projAcc' }), accHelp = el('p', { class: 'help' }, t('proj.auto.help'));
    const model = input('projModel', w.model, { placeholder: t('proj.model.ph') });
    const mcp = el('textarea', { id: 'projMcp', rows: '2', spellcheck: 'false', placeholder: 'docs=https://example.com/mcp' }); mcp.value = Object.entries(w.mcp).map(x => x.join('=')).join('\n');
    const url = input('projUrl', w.endpoint, { placeholder: 'https://' }), env = input('projEnv', w.key_env, { placeholder: 'AISW_TEAM_KEY' });
    const [std, stdRow] = tick('projStd', w.standard, t('proj.std')), stdHint = el('p', { class: 'help' });
    const skills = state.skills.map(s => [s, ...tick('projSkill-' + s, w.skills.includes(s), s)]);
    const pick = el('details', {}, el('summary', {}, t('proj.skills')), el('p', { class: 'help' }, t('proj.skills.help')), el('div', { class: 'projSkills' }, ...skills.map(x => x[2])));
    const claudeOnly = el('div', {},
      state.standard || w.standard || w.skills.length ? el('div', { class: 'projField' }, stdRow, stdHint, pick) : '',
      field(t('proj.mcp'), mcp, el('p', { class: 'help' }, t('proj.mcp.help'))),
      field(t('proj.url'), url, el('p', { class: 'help' }, t('proj.url.help'))), field(t('proj.env'), env, el('p', { class: 'help' }, t('proj.env.help'))));
    const used = [...extras(w), w.endpoint ? 'API' : ''].filter(Boolean);
    const more = el('details', { class: 'projMore' }, el('summary', {}, t('proj.more') + (used.length ? ' · ' + used.join(', ') : '')), field('Model', model), claudeOnly);
    function fill() {
      const want = acc.value || w.profile || '@best', rows = accounts(tool.value);
      acc.replaceChildren(el('option', { value: '@best' }, t('proj.auto')), ...rows.map(x => el('option', { value: x.name }, x.name + (x.relogin ? ' (' + t('health.relogin') + ')' : x.limited ? ' (' + t('proj.bad.limited') + ')' : ''))));
      if (w.profile && w.profile !== '@best' && w.provider === tool.value && !rows.some(x => x.name === w.profile)) acc.append(el('option', { value: w.profile }, t('proj.bad.gone', { name: w.profile })));
      acc.value = [...acc.options].some(o => o.value === want) ? want : '@best';
      claudeOnly.hidden = tool.value !== 'claude'; hints();
    }
    function hints() {
      const repo = (dir.value.trim().split(/[\\/]/).filter(Boolean).pop()) || '';
      pick.hidden = std.checked || !skills.length;
      stdHint.textContent = std.checked && repo && !state.registry.includes(repo) ? t('proj.std.unknown', { repo }) : t('proj.std.help');
      const api = tool.value === 'claude' && !!url.value.trim(); acc.disabled = api; accHelp.textContent = api ? t('proj.api.help') : t('proj.auto.help');
    }
    tool.addEventListener('change', fill); std.addEventListener('change', hints); url.addEventListener('input', hints);
    const save = act(async () => {
      const claude = tool.value === 'claude', endpoint = claude ? url.value.trim() : '', k = key.value.trim();
      if (!dir.value.trim()) { dir.focus(); throw Error(t('proj.need.dir')); }
      if (!k) { key.focus(); throw Error(t('proj.need.name')); }
      if (!name && Object.hasOwn(state.projects, k)) { key.focus(); throw Error(t('proj.dup', { name: k })); }
      const pairs = claude ? mcp.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(s => [s.slice(0, Math.max(0, s.indexOf('='))).trim(), s.slice(s.indexOf('=') + 1).trim()]) : [];
      if (pairs.some(x => !x[0]) || new Set(pairs.map(x => x[0])).size !== pairs.length) { more.open = true; mcp.focus(); throw Error(t('proj.mcp.bad')); }
      await call(window.api.projectSave(k, { dir: dir.value.trim(), provider: tool.value, profile: endpoint ? '' : acc.value, model: model.value.trim(), standard: claude && std.checked, skills: claude && !std.checked ? skills.filter(x => x[1].checked).map(x => x[0]) : [], mcp: Object.fromEntries(pairs), endpoint, key_env: claude ? env.value.trim() : '' }));
      await load(); list(); toast(t('proj.saved', { name: k }));
    });
    const del = name ? btn('trash', t('act.delete'), 'ghost projDel', { onclick: act(async () => {
      if (!(await confirmBox({ title: t('proj.del.title', { name }), body: t('proj.del.body'), okLabel: t('act.delete'), danger: true })).ok) return;
      await call(window.api.projectSave(name, null)); await load(); list();
    }) }) : '';
    shell(name || t('proj.add'), [el('div', { class: 'projField' }, el('label', { for: 'projDir' }, t('proj.dir')), el('div', { class: 'projRow' }, dir, browse)),
      field(t('proj.name'), key, name ? '' : el('p', { class: 'help' }, t('proj.name.help'))), field(t('proj.tool'), tool), field(t('proj.acc'), acc, accHelp), more],
    [del, btn('', t('proj.cancel'), '', { onclick: list }), btn('save', t('proj.save'), 'pri', { onclick: save })]);
    fill();
  }

  async function open(after) {
    note.textContent = '';
    try { await load(); } catch (x) { toast(x.message, true); return; }
    after(); if (!dialog.open) dialog.showModal();
  }
  $('btnProjects').hidden = false;
  $('btnProjects').addEventListener('click', () => open(list));
  window.newProjectFor = (provider, profile) => open(() => form('', { provider, profile }));
})();
