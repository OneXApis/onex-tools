'use strict';
// Thanh "đã dùng" của một tài khoản, dùng chung cho cửa sổ chính và bảng ở khay. Chỉ nhận { at, windows: [{ key, pct, resetsAt }] }.
(function () {
  const t = (k, v) => window.I18N.t(k, v);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const name = k => k === 'five_hour' ? t('usage.five_hour') : k === 'seven_day' ? t('usage.seven_day') : k.startsWith('seven_day_') ? t('usage.seven_day') + ' ' + k.slice(10) : k.startsWith('min_') ? t('usage.min', { n: k.slice(4) }) : k;
  function left(ts) { const m = Math.max(1, Math.ceil((ts * 1000 - Date.now()) / 60000)), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? t('usage.left.d', { d, h: h % 24 }) : h ? t('usage.left.h', { h, m: m % 60 }) : t('usage.left.m', { m }); }
  const p2 = n => String(n).padStart(2, '0'), day = d => p2(d.getDate()) + '/' + p2(d.getMonth() + 1);
  const when = ts => { const d = new Date(ts * 1000); return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ' ' + day(d); };
  // Dự báo là ước lượng nên chỉ nói tới giờ; dưới một giờ thì không nêu mốc (làm tròn có thể ra giờ đã qua).
  function around(ts) { if (ts - Date.now() / 1000 < 3600) return t('usage.soon'); const d = new Date(Math.round(ts / 3600) * 3600000), n = new Date(), k = x => x.toDateString(), m = new Date(n); m.setDate(n.getDate() + 1); return t('usage.around', { h: p2(d.getHours()), day: k(d) === k(n) ? t('usage.today') : k(d) === k(m) ? t('usage.tomorrow') : day(d) }); }
  function ago(ts) { const m = Math.floor((Date.now() / 1000 - ts) / 60); return m < 1 ? t('usage.now') : m < 60 ? t('usage.ago.m', { n: m }) : m < 1440 ? t('usage.ago.h', { n: Math.floor(m / 60) }) : t('usage.ago.d', { n: Math.floor(m / 1440) }); }
  // who: tên tài khoản (cho trình đọc màn hình); emptyText: chữ khi chưa có số liệu ('' thì để trống).
  function bars(u, who, emptyText) {
    const box = el('div', 'usage');
    if (!u || !u.windows.length) { if (emptyText) box.append(el('span', 'uempty', emptyText)); return box; }
    for (const w of u.windows) {
      const line = el('div', 'uline'), m = el('div', 'ubar' + (w.pct >= 95 ? ' bad' : w.pct >= 80 ? ' warn' : '')), fill = el('i');
      fill.style.width = Math.max(w.pct, w.pct > 0 ? 2 : 0) + '%'; m.append(fill);
      m.setAttribute('role', 'meter'); m.setAttribute('aria-valuemin', '0'); m.setAttribute('aria-valuemax', '100'); m.setAttribute('aria-valuenow', String(w.pct)); m.setAttribute('aria-label', t('usage.aria', { name: who, win: name(w.key) }));
      line.append(el('span', 'uname', name(w.key)), m, el('span', 'upct', Math.round(w.pct) + '%'), el('span', 'ureset', w.reset ? t('usage.gone', { at: when(w.resetsAt) }) : t('usage.reset', { left: left(w.resetsAt), at: when(w.resetsAt) })));
      box.append(line);
      if (w.forecast) box.append(el('div', 'ufore' + (w.forecast.hitAt ? ' warn' : ''), w.forecast.hitAt ? t('usage.hit', { when: around(w.forecast.hitAt) }) : t('usage.enough')));
    }
    box.append(el('span', 'uat', t('usage.at', { ago: ago(u.at) })));
    return box;
  }
  // Giống nextAccount của lõi: khung riêng một model không tính; cùng một tài khoản (trùng mã) hết limit thì bỏ cả nhóm.
  const whole = x => (x.usage ? x.usage.windows : []).filter(w => w.key === 'five_hour' || w.key === 'seven_day' || w.key.startsWith('min_'));
  const used = x => { const w = whole(x); return w.length ? Math.max(...w.map(y => y.pct)) : 50; };
  const hour = x => { const w = x.useFirst && x.usage.windows.find(y => y.key === 'seven_day'); return w ? Math.floor(w.resetsAt / 3600) : 1e9; };
  const needs = x => !!x.health && x.health.state === 'relogin';
  const better = (a, b) => (b.pinned - a.pinned) || (hour(a) - hour(b)) || (used(a) - used(b)) || a.name.localeCompare(b.name);
  // Tài khoản đang dùng mà hết limit, và nên chuyển sang đâu.
  function limitAdvice(list) {
    const act = list.find(x => x.inUse && x.limited != null); if (!act) return null;
    const spent = new Set(list.filter(x => x.id && x.limited != null).map(x => x.id));
    return { act, next: list.filter(x => x !== act && !x.active && x.limited == null && !spent.has(x.id) && !needs(x)).sort(better)[0] || null };
  }
  window.usageBars = bars; window.limitAdvice = limitAdvice; window.betterAccount = better;
})();
