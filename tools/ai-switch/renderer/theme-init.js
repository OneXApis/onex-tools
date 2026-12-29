'use strict';
// Chạy trước khi vẽ giao diện để không bị nháy sai theme/ngôn ngữ.
(function () {
  var p = {};
  try { p = JSON.parse(localStorage.getItem('aisw.prefs') || '{}'); } catch (e) {}
  var r = document.documentElement;
  if (p.theme === 'light' || p.theme === 'dark') r.setAttribute('data-theme', p.theme);
  var lang = p.lang === 'en' || p.lang === 'vi' ? p.lang : ((navigator.language || 'vi').toLowerCase().indexOf('vi') === 0 ? 'vi' : 'en');
  r.setAttribute('lang', lang);
})();
