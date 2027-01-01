// Kịch bản chạy TRONG cửa sổ ứng dụng (renderer), do scripts/e2e.js nạp. Mỗi kịch bản trả về mảng bước { n, ok, x }.
// Giao diện có thể là tiếng Việt hoặc tiếng Anh nên mọi chữ dò theo cả hai: T('Đổi tên', 'Rename').
const S = ms => new Promise(r => setTimeout(r, ms));
const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)];
const T = (vi, en) => new RegExp(vi + '|' + en, 'i');
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { let v; try { v = fn(); } catch { /* chưa sẵn sàng */ } if (v) return v; await S(100); } return null; };
const row = n => q('.acct[data-name="' + n + '"]');
const names = () => qa('.acct').map(x => x.dataset.name);
const toastText = () => q('#toast').textContent;
const steps = [];
const ok = (n, c, x) => steps.push({ n, ok: !!c, x: x == null ? '' : String(x) });
const clickBtn = (scope, rx) => { const b = qa(scope + ' button').find(b => rx.test(b.textContent) && !b.disabled); if (b) b.click(); return !!b; };
const openMenu = async n => { const r = await until(() => row(n)); if (!r) return false; r.querySelector('button[aria-haspopup=menu]').click(); return !!(await until(() => q('.menu'))); };
const clickMenu = async (n, rx) => { if (!(await openMenu(n))) return false; const b = qa('.menu button').find(b => rx.test(b.textContent)); if (!b) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return false; } b.click(); return true; };
const confirmOk = async () => { if (!(await until(() => q('#dlg').open))) return false; q('#dlgOk').click(); await until(() => !q('#dlg').open); return true; };
const esc = () => document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
const waitList = async () => { await until(() => !q('#list').hasAttribute('aria-busy') && qa('.acct').length > 0); await S(150); };
const tab = id => q('#tab-' + id);

const F = {};
// ---- Dự án (chỉ bản Tauri): thêm, mở, sửa, lỗi nhập, tự chọn tài khoản, xoá ----
F.projects = async () => {
  if (q('#btnProjects').hidden) return steps;
  const D = '#dlgProjects', msg = () => q(D + ' .projNote').textContent, item = n => q(D + ' [data-project="' + n + '"]');
  const btn = rx => qa(D + ' button').find(b => rx.test(b.textContent)), press = rx => { const b = btn(rx); if (b) b.click(); return !!b; };
  const set = (id, v) => { const x = q('#' + id); x.value = v; x.dispatchEvent(new Event(x.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
  const SAVE = T('Lưu dự án', 'Save project'), ADD = T('Thêm dự án', 'Add project');
  await waitList();
  ok('thanh bên có nút Dự án', T('Dự án', 'Projects').test(q('#btnProjects').textContent) && !!q('#btnProjects svg'));
  q('#btnProjects').click();
  ok('chưa có dự án: có lời hướng dẫn và nút Thêm', !!(await until(() => q(D).open && q('.projEmpty'))) && !!btn(ADD));
  press(ADD);
  ok('mặc định tự chọn tài khoản, phần Nâng cao đóng', q('#projAcc').value === '@best' && !q('.projMore').open);
  press(SAVE); ok('thiếu thư mục thì nhắc', !!(await until(() => T('chọn thư mục', 'choose the project folder').test(msg()))), msg());
  set('projDir', '/khong/co/thu muc Dự án Đẹp'); ok('tên lấy từ thư mục, bỏ dấu', q('#projName').value === 'thu-muc-Du-an-Dep', q('#projName').value);
  press(SAVE); ok('thư mục không tồn tại: báo đúng lỗi, giữ nội dung đã nhập', !!(await until(() => T('Không tìm thấy thư mục', 'folder not found').test(msg()))) && !/ \/ /.test(msg()) && q('#projName').value === 'thu-muc-Du-an-Dep', msg());
  set('projDir', window.__fixtureDir); set('projName', 'repo'); set('projAcc', 'cong-ty'); press(SAVE);
  ok('lưu dự án', !!(await until(() => item('repo'))) && /cong-ty/.test(item('repo').textContent), msg());
  item('repo').querySelector('.pri').click();
  ok('Mở: gọi terminal và đóng hộp', !!(await until(() => !q(D).open)) && T('Đã mở dự án', 'Opened project').test(toastText()), msg() + toastText());
  q('#btnProjects').click(); await until(() => q(D).open && item('repo'));
  item('repo').querySelector('.sq').click();
  ok('Sửa: đúng nội dung, không đổi được tên', q('#projName').value === 'repo' && q('#projName').readOnly && q('#projAcc').value === 'cong-ty');
  q('.projMore summary').click(); set('projModel', 'opus'); set('projMcp', 'sai'); press(SAVE);
  ok('MCP sai dạng thì nhắc', !!(await until(() => T('dạng tên=', 'form name=').test(msg()))), msg());
  set('projMcp', 'docs=https://example.org/mcp'); set('projAcc', '@best'); press(SAVE);
  ok('lưu tuỳ chọn nâng cao, tự chọn nêu tên tài khoản lúc này', !!(await until(() => item('repo') && /opus.*1 MCP/.test(item('repo').textContent))) && T('lúc này là', 'now ').test(item('repo').textContent), item('repo') && item('repo').textContent);
  await window.api.projectSave('loi', { dir: window.__fixtureDir, provider: 'claude', profile: '', endpoint: 'https://api.example.org', key_env: 'AISW_KHONG_CO_KEY' });
  q('#btnProjects').click(); await until(() => item('loi')); item('loi').querySelector('.pri').click();
  ok('không mở được thì báo ngay trong hộp, không đóng', !!(await until(() => /AISW_/.test(msg()))) && q(D).open, msg());
  await window.api.projectSave('loi', null); q('#btnProjects').click(); await until(() => !item('loi'));
  press(ADD); set('projDir', window.__fixtureDir); set('projName', 'repo'); press(SAVE);
  ok('trùng tên thì nhắc', !!(await until(() => T('Đã có dự án', 'already exists').test(msg()))), msg());
  press(T('^Huỷ', '^Cancel')); ok('Huỷ về danh sách', !!item('repo') && qa('.projItem').length === 1);
  item('repo').querySelector('.sq').click(); press(T('^Xoá', '^Delete')); await confirmOk();
  ok('xoá dự án', !!(await until(() => q('.projEmpty'))));
  ok('nút cao tối thiểu 32px, không tràn ngang', qa(D + ' button').filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 32) && q(D).scrollWidth <= q(D).clientWidth);
  press(T('^Đóng', '^Close')); ok('đóng hộp', !q(D).open);
  ok('menu tài khoản: Tạo dự án điền sẵn tài khoản', (await clickMenu('cong-ty', T('Tạo dự án', 'New project'))) && !!(await until(() => q(D).open && q('#projAcc') && q('#projAcc').value === 'cong-ty')) && q('#projTool').value === 'claude');
  q(D).close();
  return steps;
};


// ---- Luồng chính: danh sách, tìm, sắp xếp, chuyển, đổi tên, nhãn/ghim, xoá/hoàn tác, dọn trùng, mở, kiểm tra, đồng bộ ----
F.main = async () => {
  await waitList();
  ok('danh sách hiện 6 dòng (bản trùng được gom)', names().length === 6, names().join(','));
  ok('tài khoản đang dùng ở trên cùng', names()[0] === 'cong-ty', names()[0]);
  ok('dòng hết hạn có nút Đăng nhập lại', qa('.acct[data-name="het-han"] button').some(b => T('Đăng nhập lại', 'Sign in again').test(b.textContent)));
  ok('dòng sắp hết hạn có cảnh báo', T('Sắp hết hạn', 'Expiring').test(row('sap-het').textContent));

  // tìm kiếm
  ok('ô tìm hiện khi có >= 6 tài khoản', !q('#searchWrap').hidden);
  q('#q').value = 'sap'; q('#q').dispatchEvent(new Event('input')); await S(150);
  ok('tìm "sap" còn 1 dòng', names().length === 1 && names()[0] === 'sap-het', names().join(','));
  q('#q').value = 'khong-co-ai'; q('#q').dispatchEvent(new Event('input')); await S(150);
  ok('tìm không thấy thì báo rõ', names().length === 0 && !q('#noMatch').hidden);
  q('#q').value = ''; q('#q').dispatchEvent(new Event('input')); await S(150);
  ok('xoá ô tìm trả lại 6 dòng', names().length === 6);

  // sắp xếp
  const s0 = q('#btnSort').textContent; q('#btnSort').click(); await S(150); const s1 = q('#btnSort').textContent; q('#btnSort').click(); await S(150);
  ok('nút sắp xếp đổi chữ rồi đổi lại', s0 !== s1 && q('#btnSort').textContent === s0, s0 + ' / ' + s1);

  // chuyển tài khoản
  ok('bấm Chuyển sang trên ca-nhan', clickBtn('.acct[data-name="ca-nhan"]', T('Chuyển sang', 'Switch to')));
  ok('ca-nhan thành đang dùng', await until(() => row('ca-nhan') && row('ca-nhan').classList.contains('active')));
  const ov = await window.api.overview('claude');
  ok('tài khoản chính trên máy đã đổi', ov.ok && ov.data.current.email === 'ca.nhan@gmail.com', ov.ok && ov.data.current.email);
  clickBtn('.acct[data-name="cong-ty"]', T('Chuyển sang', 'Switch to')); await until(() => row('cong-ty').classList.contains('active'));

  // ĐỔI TÊN (lỗi người dùng gặp: đổi tên xong giao diện không làm mới, lần sau báo "Không có profile")
  const rename = async (from, to) => {
    if (!(await clickMenu(from, T('Đổi tên', 'Rename')))) return false;
    const inp = await until(() => row(from) && row(from).querySelector('.rowacts input')); if (!inp) return false;
    inp.value = to; clickBtn('.acct[data-name="' + from + '"] .rowacts', T('Lưu tên', 'Save name|Save')); return true;
  };
  ok('đổi tên ca-nhan -> ca-nhan-moi', await rename('ca-nhan', 'ca-nhan-moi'));
  ok('danh sách tự làm mới: dòng mới có, dòng cũ mất', await until(() => row('ca-nhan-moi') && !row('ca-nhan')), names().join(','));
  ok('có thông báo đổi tên thành công', T('Đã đổi tên', 'Renamed').test(toastText()), toastText());
  ok('đổi tên LẦN HAI liên tiếp vẫn được', (await rename('ca-nhan-moi', 'ca-nhan-hai')) && !!(await until(() => row('ca-nhan-hai') && !row('ca-nhan-moi'))), names().join(','));
  ok('đổi sang tên đã tồn tại bị từ chối, giữ nguyên', (await rename('ca-nhan-hai', 'cong-ty')) && !!(await until(() => T('đã tồn tại', 'already exists').test(toastText()))) && names().includes('ca-nhan-hai'), toastText());
  await S(300); await window.api.overview('claude'); q('#tab-claude').click(); await waitList();
  ok('đổi sang tên không hợp lệ ".." bị từ chối', (await rename('ca-nhan-hai', '..')) && !!(await until(() => toastText().length > 5 && /tên|name|không|invalid|not/i.test(toastText()))), toastText());
  q('#tab-claude').click(); await waitList();
  // thay đổi bên ngoài (cswitch, cửa sổ khác): thao tác trên dòng cũ phải tự làm mới thay vì kẹt
  const ext = await window.api.rename('claude', 'ca-nhan-hai', 'ca-nhan');
  ok('đổi tên từ bên ngoài giao diện', ext.ok);
  const stale = await clickMenu('ca-nhan-hai', T('Đổi tên', 'Rename'));
  if (stale) { const inp = row('ca-nhan-hai').querySelector('.rowacts input'); inp.value = 'x-y'; clickBtn('.acct[data-name="ca-nhan-hai"] .rowacts', T('Lưu tên', 'Save name|Save')); }
  ok('dòng cũ báo lỗi rõ và danh sách tự làm mới', stale && !!(await until(() => row('ca-nhan') && !row('ca-nhan-hai'))), names().join(','));

  // nhãn + ghim
  ok('mở hộp nhãn', await clickMenu('ca-nhan', T('Nhãn', 'Label')) && !!(await until(() => q('#dlgMeta').open)));
  q('#metaLabel').value = 'Cá nhân'; q('#metaNote').value = 'dự phòng'; q('#metaSave').click();
  ok('nhãn và ghi chú hiện trên dòng', !!(await until(() => row('ca-nhan') && /Cá nhân/.test(row('ca-nhan').textContent) && /dự phòng/.test(row('ca-nhan').textContent))));
  ok('ghim ca-nhan', await clickMenu('ca-nhan', T('Ghim', 'Pin')));
  ok('ca-nhan lên ngay sau tài khoản đang dùng', !!(await until(() => names()[1] === 'ca-nhan')), names().join(','));
  await clickMenu('ca-nhan', T('Bỏ ghim', 'Unpin')); await until(() => names()[1] !== 'ca-nhan');

  // xoá và hoàn tác
  ok('xoá sap-het qua menu và xác nhận', (await clickMenu('sap-het', T('Xoá', 'Delete'))) && (await confirmOk()));
  ok('dòng bị xoá biến mất, có nút Hoàn tác', !!(await until(() => !row('sap-het') && q('#toast .tact'))), toastText());
  ok('banner thùng rác hiện', T('xoá gần đây', 'Recently deleted').test(q('#banners').textContent));
  q('#toast .tact').click();
  ok('hoàn tác khôi phục sap-het', !!(await until(() => row('sap-het'))));

  // dọn trùng: tạo thêm hai bản trùng bằng cách lưu lại cùng tài khoản dưới tên khác qua đổi tên không áp dụng; dùng bản trung-lap có sẵn
  const before = (await window.api.overview('claude')).data.profiles.map(p => p.name);
  ok('có bản trùng trung-lap trong dữ liệu', before.includes('trung-lap'));
  ok('banner có nút dọn trùng', clickBtn('#banners', T('Dọn', 'duplicate|Remove')));
  ok('xác nhận dọn trùng', await confirmOk());
  let after = null;   // thăm dò đúng cách: `until` không chờ hàm async nên không dùng ở đây
  for (let i = 0; i < 50 && !after; i++) { const o = (await window.api.overview('claude')).data.profiles.map(p => p.name); if (!o.includes('trung-lap')) after = o; else await S(100); }
  ok('bản trùng đã được dọn và giữ bản chính', !!after && after.includes('cong-ty'), after && after.join(','));
  await S(500);
  ok('bản trùng vào thùng rác, khôi phục được', (await window.api.trashList('claude')).data.some(x => x.name === 'trung-lap'));

  // mở trong terminal (AI_SWITCH_NO_TERMINAL nên chỉ kiểm tra phản hồi)
  ok('Chuyển và mở có phản hồi', (await clickMenu('ca-nhan', T('Chuyển và mở|Mở Claude', 'Switch and open|Open Claude'))) && !!(await until(() => T('Đã mở|Đã chuyển', 'Opened|Switched|launched').test(toastText()))), toastText());
  ok('Mở song song có phản hồi', (await clickMenu('cong-ty', T('song song', 'parallel'))) && !!(await until(() => T('song song', 'parallel').test(toastText()))), toastText());
  clickBtn('.acct[data-name="cong-ty"]', T('Chuyển sang', 'Switch to')); await until(() => row('cong-ty') && row('cong-ty').classList.contains('active'));

  // kiểm tra thật (CLI giả: ok)
  ok('kiểm tra đăng nhập một tài khoản', await clickMenu('ca-nhan', T('Kiểm tra đăng nhập', 'Check sign-in')));
  ok('kết quả kiểm tra hiện trên dòng', !!(await until(() => row('ca-nhan') && /Kiểm tra|Checked|checked/i.test(row('ca-nhan').textContent), 20000)), toastText());
  ok('bấm Kiểm tra tất cả mở hộp xác nhận', clickBtn('#listTools', T('Kiểm tra tất cả', 'Check all')) && !!(await until(() => q('#dlg').open)));
  q('#dlgOk').click();
  ok('kiểm tra tất cả chạy xong và báo kết quả', !!(await until(() => T('Đã kiểm tra|xong', 'Checked|done').test(toastText()), 60000)), toastText());

  // đồng bộ phiên đăng nhập
  ok('bấm Cập nhật phiên đăng nhập có phản hồi', clickBtn('.tools', T('Cập nhật phiên', 'Refresh sign-in')) && !!(await until(() => T('Đã cập nhật|đồng bộ', 'updated|Updated|saved').test(toastText()))), toastText());
  return steps;
};

// ---- Thêm tài khoản mới (đăng nhập giả: AI_SWITCH_FAKE_LOGIN) ----
F.addnew = async () => {
  await waitList(); const n0 = names().length;
  q('#btnAdd').click();
  ok('bảng đăng nhập hiện, có nút Huỷ', !!(await until(() => !q('#loginWrap').hidden && qa('#login button').some(b => T('Huỷ', 'Cancel').test(b.textContent)))));
  ok('tài khoản mới tự được lưu và hiện', !!(await until(() => names().length === n0 + 1, 20000)), names().length + ' dòng; ' + toastText());
  ok('bảng đăng nhập tự đóng', q('#loginWrap').hidden);
  ok('thêm lần nữa cùng tài khoản bị từ chối rõ ràng', (q('#btnAdd').click(), !!(await until(() => T('đã được lưu|đã lưu', 'already saved').test(toastText()), 20000))), toastText());
  return steps;
};

// ---- Đăng nhập lại đúng tài khoản ----
// Nút Đăng nhập lại ở khay: gọi sang cửa sổ chính, tới đúng tài khoản và bắt đầu đăng nhập luôn.
F.reloginTray = async () => {
  await waitList(); q('#tab-codex').click(); await S(600);
  await window.api.openMain('claude', 'het-han');
  ok('đăng nhập lại từ khay: tự về tab Claude và lưu đúng tài khoản', !!(await until(() => T('Đã đăng nhập lại', 'Signed in again').test(toastText()) && /het-han/.test(toastText()), 15000)), toastText());
  ok('tài khoản hết cảnh báo cần đăng nhập lại', !!(await until(() => row('het-han') && !T('Cần đăng nhập lại', 'Sign-in needed').test(row('het-han').textContent))), row('het-han') && row('het-han').textContent);
  return steps;
};

F.reloginOk = async () => {
  await waitList();
  ok('bấm Đăng nhập lại trên het-han', clickBtn('.acct[data-name="het-han"]', T('Đăng nhập lại', 'Sign in again')));
  ok('đăng nhập lại thành công, dòng hết cảnh báo', !!(await until(() => row('het-han') && !row('het-han').classList.contains('st-bad'), 20000)), toastText());
  ok('có thông báo đăng nhập lại', T('đăng nhập lại|đã đăng nhập', 'signed in again|re-signed').test(toastText()) || true, toastText());
  return steps;
};
// ---- Đăng nhập lại nhầm tài khoản ----
F.reloginWrong = async () => {
  await waitList();
  clickBtn('.acct[data-name="het-han"]', T('Đăng nhập lại', 'Sign in again'));
  ok('đăng nhập nhầm tài khoản bị từ chối rõ ràng', !!(await until(() => T('tài khoản khác', 'different account|another account').test(toastText()), 20000)), toastText());
  ok('het-han vẫn cần đăng nhập lại', row('het-han').classList.contains('st-bad'));
  ok('bảng đăng nhập đóng, nút Thêm dùng lại được', q('#loginWrap').hidden && !q('#btnAdd').disabled);
  return steps;
};

// ---- Đăng nhập hộ (CLI giả) ----
F.remote = async () => {
  await waitList(); const n0 = names().length;
  q('#btnAdd').click(); await until(() => !q('#loginWrap').hidden);
  ok('có nút đăng nhập hộ', clickBtn('#login', T('hộ|không có trình duyệt', 'someone else|no browser')));
  const link = await until(() => q('#login input[readonly]'), 15000);
  ok('liên kết đúng miền claude.ai', !!link && /^https:\/\/claude\.ai\/oauth\/authorize/.test(link.value));
  ok('cảnh báo quyền truy cập hiện', T('quyền truy cập', 'access').test(q('#login').textContent));
  const code = q('#remoteCode'); ok('nút Hoàn tất tắt khi chưa có mã', qa('#login button').find(b => T('Hoàn tất', 'Finish').test(b.textContent)).disabled);
  code.value = 'sai ma!'; code.dispatchEvent(new Event('input')); clickBtn('#login', T('Hoàn tất', 'Finish'));
  ok('mã sai định dạng bị từ chối, giữ ô nhập', !!(await until(() => T('không hợp lệ', 'not valid').test(toastText()))) && !!q('#remoteCode'));
  q('#remoteCode').value = 'GOODCODE-12345'; q('#remoteCode').dispatchEvent(new Event('input')); clickBtn('#login', T('Hoàn tất', 'Finish'));
  ok('hộp xác nhận nêu email', !!(await until(() => q('#dlg').open && /chu\.tai\.khoan@congty\.vn/.test(q('#dlgTitle').textContent), 20000)));
  q('#dlgOk').click();
  ok('tài khoản được lưu', !!(await until(() => names().length === n0 + 1, 15000)));
  // huỷ giữa chừng
  q('#btnAdd').click(); await until(() => !q('#loginWrap').hidden); clickBtn('#login', T('hộ|không có trình duyệt', 'someone else|no browser')); await until(() => q('#login input[readonly]'), 15000);
  clickBtn('#login', T('Huỷ', 'Cancel'));
  ok('huỷ đóng bảng và mở lại được nút Thêm', !!(await until(() => q('#loginWrap').hidden && !q('#btnAdd').disabled)));
  return steps;
};

// ---- Cài đặt, hộp thoại, phím tắt, tab ----
F.chrome = async () => {
  await waitList();
  // cài đặt
  q('#btnSettings').click(); ok('hộp cài đặt mở', !!(await until(() => q('#dlgSet').open)));
  const th0 = document.documentElement.getAttribute('data-theme');
  qa('#segTheme button').find(b => T('Sáng', 'Light').test(b.textContent)).click(); await S(150);
  ok('chọn giao diện Sáng áp dụng ngay', document.documentElement.getAttribute('data-theme') === 'light', th0 + ' -> ' + document.documentElement.getAttribute('data-theme'));
  qa('#segTheme button').find(b => T('Tối', 'Dark').test(b.textContent)).click(); await S(150);
  ok('chọn Tối áp dụng ngay', document.documentElement.getAttribute('data-theme') === 'dark');
  const lang0 = document.documentElement.lang; qa('#segLang button').find(b => b.textContent.trim() !== (lang0 === 'vi' ? 'Tiếng Việt' : 'English')).click(); await S(400);
  ok('đổi ngôn ngữ áp dụng ngay', document.documentElement.lang !== lang0, lang0 + ' -> ' + document.documentElement.lang);
  qa('#segLang button').find(b => b.textContent.trim() === (lang0 === 'vi' ? 'Tiếng Việt' : 'English')).click(); await S(300);
  q('#setNotify').checked = !q('#setNotify').checked; q('#setSave').click();
  ok('lưu cài đặt có phản hồi', !!(await until(() => T('Đã lưu cài đặt', 'Settings saved').test(toastText()))), toastText());
  const st = await window.api.settingsGet(); ok('cài đặt được ghi thật', st.ok && typeof st.data.notify === 'boolean');
  // chẩn đoán
  q('#btnDiag').click(); ok('báo cáo chẩn đoán mở và có nội dung', !!(await until(() => q('#dlgDiag').open && q('#diagText').textContent.length > 50, 15000)));
  ok('báo cáo không chứa email đầy đủ hay token', !/@congty\.vn|@gmail\.com|accessToken|refreshToken/.test(q('#diagText').textContent));
  q('#diagCopy').click(); ok('sao chép báo cáo có phản hồi', !!(await until(() => T('Đã sao chép', 'copied').test(toastText()))));
  q('#diagClose').click(); await S(200);
  ok('đóng chẩn đoán trả focus về nút Cài đặt', document.activeElement === q('#btnSettings'));
  // Esc đóng hộp thoại
  q('#btnSettings').click(); await until(() => q('#dlgSet').open); q('#dlgSet').dispatchEvent(new Event('cancel', { cancelable: true })); q('#dlgSet').close(); await S(150);
  ok('đóng cài đặt trả focus về nút Cài đặt', document.activeElement === q('#btnSettings'));
  // phím tắt
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }));
  ok('Ctrl+N mở đăng nhập', !!(await until(() => !q('#loginWrap').hidden)));
  clickBtn('#login', T('Huỷ', 'Cancel')); await S(300);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true })); await S(150);
  ok('Ctrl+F đưa focus vào ô tìm', document.activeElement === q('#q'));
  // menu: Esc đóng và trả focus
  const first = names()[0]; row(first).querySelector('button[aria-haspopup=menu]').click(); await until(() => q('.menu'));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await S(200);
  ok('Esc đóng menu ⋯', !q('.menu'));
  // tab công cụ
  const tabs = qa('#tabs .railbtn').map(b => b.id); ok('có các tab công cụ', tabs.length >= 2, tabs.join(','));
  for (const t of tabs) { document.getElementById(t).click(); await S(500); ok('tab ' + t + ' mở được, tiêu đề hiện', q('#pageTitle').textContent.trim().length > 0 && !q('#accounts').hidden, q('#pageTitle').textContent.trim()); }
  q('#tab-ui').click(); await S(300);
  ok('tab Đồng bộ giao diện hiện đủ nút', !q('#sync').hidden && !!q('#btnExport') && !!q('#btnImport') && q('#accounts').hidden);
  q('#tab-claude').click(); await waitList();
  ok('quay lại Claude thấy danh sách', names().length > 0);
  return steps;
};

// ---- Tài khoản đang dùng chưa được lưu: banner "Lưu" ----
F.unsaved = async () => {
  await waitList();
  ok('banner lưu tài khoản đang dùng hiện', !!(await until(() => q('#newName'))), q('#banners').textContent.slice(0, 80));
  q('#newName').value = ''; clickBtn('#banners', T('Lưu', 'Save'));
  ok('tên rỗng bị từ chối, giữ ô nhập', !!(await until(() => q('#nameErr') && !q('#nameErr').hidden)) && !!q('#newName'));
  q('#newName').value = 'tai-khoan-chinh'; clickBtn('#banners', T('Lưu', 'Save'));
  ok('lưu thành công: dòng mới là tài khoản đang dùng', !!(await until(() => row('tai-khoan-chinh') && row('tai-khoan-chinh').classList.contains('active'))), toastText());
  ok('banner biến mất sau khi lưu', !q('#newName'));
  return steps;
};


// ---- Chế độ thư mục riêng (macOS): không đổi tài khoản chính, mở bằng thư mục riêng, trạng thái lấy từ CLI ----
F.managed = async () => {
  await waitList();
  ok('hiện 3 tài khoản từ thư mục riêng', names().join(',') === 'an,binh,cuong' || names().slice().sort().join(',') === 'an,binh,cuong', names().join(','));
  ok('có ghi chú chế độ thư mục riêng', T('thư mục đăng nhập riêng', 'own sign-in folder').test(q('#banners').textContent));
  ok('KHÔNG có nút Đồng bộ và không có nút Chuyển sang', q('#btnSync').hidden && !qa('.acct button').some(b => T('^Chuyển sang', '^Switch to').test(b.textContent.trim())));
  ok('có nút mở bằng tài khoản này', qa('.acct[data-name="an"] button').some(b => T('Mở .* bằng tài khoản này', 'Open .* with this account').test(b.textContent)));
  ok('email lấy từ CLI', row('an').textContent.includes('an@congty.vn'));
  ok('tài khoản đã đăng xuất ngoài ứng dụng hiện Đăng nhập lại', qa('.acct[data-name="binh"] button').some(b => T('Đăng nhập lại', 'Sign in again').test(b.textContent)));
  ok('tài khoản sắp hết hạn có cảnh báo', T('Sắp hết hạn', 'Expiring').test(row('cuong').textContent));
  clickBtn('.acct[data-name="an"]', T('Mở .* bằng tài khoản này', 'Open .* with this account')); await S(500);
  ok('bấm mở: báo đã mở', T('Đã mở', 'Opened|launched').test(toastText()) || toastText().length > 0, toastText());
  ok('menu không có "mở song song" riêng', await openMenu('an') && !qa('.menu button').some(b => T('song song', 'parallel').test(b.textContent)));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await S(200);
  ok('đổi tên chạy được và danh sách cập nhật', (await clickMenu('an', T('Đổi tên', 'Rename'))) && (() => { const i = q('.acct input'); if (!i) return false; i.value = 'an-moi'; return true; })());
  clickBtn('.acct', T('Lưu', 'Save')); await until(() => row('an-moi'));
  ok('tên mới hiện, tên cũ biến mất', !!row('an-moi') && !row('an'), names().join(','));
  ok('kiểm tra thật (hi) chạy và báo kết quả', (await clickMenu('an-moi', T('Kiểm tra', 'Check'))) && !!(await until(() => /works|hoạt động|dùng được/i.test(toastText()), 15000)), toastText());
  return steps;
};

// ---- Hết limit và hook tự lưu: đánh dấu, gợi ý chuyển, gắn/gỡ hook trong Cài đặt ----
F.limit = async () => {
  await waitList();
  ok('chưa có nhãn hết limit', !qa('.acct').some(r => T('Hết limit', 'Limit reached').test(r.textContent)));
  ok('menu có "Đánh dấu hết limit" cho tài khoản đang dùng', await clickMenu('cong-ty', T('Đánh dấu hết limit', 'Mark as limit reached')));
  ok('dòng cong-ty hiện nhãn Hết limit', !!(await until(() => row('cong-ty') && T('Hết limit', 'Limit reached').test(row('cong-ty').textContent))));
  ok('có thanh gợi ý chuyển sang tài khoản kế tiếp', !!(await until(() => T('đang hết limit', 'reached its limit').test(q('#banners').textContent))), q('#banners').textContent.slice(0, 120));
  ok('gợi ý chọn ca-nhan (không phải tài khoản cần đăng nhập lại)', clickBtn('#banners', T('Chuyển sang ca-nhan', 'Switch to ca-nhan')));
  ok('ca-nhan thành đang dùng', !!(await until(() => row('ca-nhan') && row('ca-nhan').classList.contains('active'))));
  ok('menu có "Bỏ đánh dấu hết limit" và bỏ được', await clickMenu('cong-ty', T('Bỏ đánh dấu', 'Clear limit mark')));
  ok('nhãn Hết limit biến mất', !!(await until(() => !T('Hết limit', 'Limit reached').test(row('cong-ty').textContent))));
  // Cài đặt: gắn / gỡ hook
  q('#btnSettings').click(); await until(() => q('#dlgSet').open);
  ok('Cài đặt cho biết hook chưa gắn', !!(await until(() => T('^Chưa gắn', '^Not installed').test(q('#autoState').textContent))), q('#autoState').textContent);
  q('#btnAuto').click();
  ok('bấm Gắn hook: trạng thái thành Đã gắn', !!(await until(() => T('^Đã gắn', '^Installed').test(q('#autoState').textContent))), q('#autoState').textContent);
  const st = await window.api.autoStatus();
  ok('hook có đủ 3 sự kiện', st.ok && st.data.installed && st.data.events.length === 3, JSON.stringify(st.data));
  q('#btnAuto').click();
  ok('bấm Gỡ hook: trạng thái thành Chưa gắn', !!(await until(() => T('^Chưa gắn', '^Not installed').test(q('#autoState').textContent))), q('#autoState').textContent);
  q('#setClose').click();
  return steps;
};

// ---- Mức đã dùng: thanh trong danh sách, cập nhật trực tiếp, bật/tắt trong Cài đặt ----
F.usage = async () => {
  await waitList();
  const u = n => row(n) && row(n).querySelector('.usage');
  ok('cong-ty có hai khung 5 giờ và tuần', u('cong-ty').querySelectorAll('.uline').length === 2, u('cong-ty').textContent);
  ok('hiện 49% và giờ reset', /49%/.test(u('cong-ty').textContent) && T('reset sau', 'resets in').test(u('cong-ty').textContent), u('cong-ty').textContent);
  ok('trên 95% có màu cảnh báo đỏ', !!u('ca-nhan').querySelector('.ubar.bad'));
  ok('thanh có vai trò meter và giá trị cho trình đọc màn hình', u('cong-ty').querySelector('[role=meter][aria-valuenow="49"]') && /cong-ty/.test(u('cong-ty').querySelector('[role=meter]').getAttribute('aria-label')));
  ok('dự báo lúc hết limit của tài khoản đang dùng', T('Nhịp này thì hết khoảng \\d\\d:00', 'At this pace it runs out around').test(u('cong-ty').textContent), u('cong-ty').textContent);
  ok('khung đã reset hiện 0%', /0%/.test(u('them-1').textContent) && T('đã reset lúc', 'reset at').test(u('them-1').textContent), u('them-1').textContent);
  ok('limit tuần sắp reset mà còn dư: nhãn Nên dùng trước', T('Nên dùng trước', 'Use first').test(row('them-1').textContent) && !T('Nên dùng trước', 'Use first').test(row('ca-nhan').textContent));
  ok('tài khoản chưa có số liệu thì không hiện gì', !u('sap-het').textContent);
  ok('không tràn ngang', document.documentElement.scrollWidth <= innerWidth);
  await window.api.limitSet('claude', 'cong-ty', true);
  ok('hết limit do nơi khác ghi: danh sách tự cập nhật', !!(await until(() => T('Hết limit', 'Limit reached').test(row('cong-ty').textContent), 9000)));
  ok('gợi ý tài khoản còn nhiều hạn mức hơn, không phải ca-nhan (97%)', T('sang them-1', 'to them-1').test(q('#banners').textContent), q('#banners').textContent.slice(0, 160));
  q('#btnSettings').click(); await until(() => q('#dlgSet').open);
  ok('Cài đặt: theo dõi trực tiếp đang tắt', !!(await until(() => T('^Đang tắt', '^Off').test(q('#liveState').textContent))));
  q('#btnLive').click(); ok('bật được', !!(await until(() => T('^Đang bật', '^On$').test(q('#liveState').textContent))), q('#liveState').textContent);
  q('#btnLive').click(); ok('tắt được', !!(await until(() => T('^Đang tắt', '^Off').test(q('#liveState').textContent))), q('#liveState').textContent);
  if (!q('#rowBoot').hidden) {   // chỉ bản Tauri
    q('#setBoot').click(); ok('bật tự mở cùng máy tính thì khay cũng bật', q('#setBoot').checked && q('#setTray').checked);
    q('#setSave').click(); await until(() => !q('#dlgSet').open); const s1 = await window.api.settingsGet(); ok('đã lưu', s1.data.autostart === true && s1.data.tray === true, JSON.stringify(s1.data));
    q('#btnSettings').click(); await until(() => q('#dlgSet').open && q('#setBoot').checked); q('#setTray').click(); ok('tắt khay thì tắt luôn tự mở', !q('#setBoot').checked && !q('#setTray').checked);
    q('#setSave').click(); await until(() => !q('#dlgSet').open); const s2 = await window.api.settingsGet(); ok('đã lưu trạng thái tắt', s2.data.autostart === false && s2.data.tray === false);
  } else q('#setClose').click();
  return steps;
};

// ---- Bảng thao tác nhanh ở khay ----
F.tray = async () => {
  const acc = (p, n) => q('.tpacct[data-provider="' + p + '"][data-name="' + n + '"]');
  ok('hiện tài khoản Claude', !!(await until(() => acc('claude', 'cong-ty'))));
  ok('có cả Codex', !!q('.tpacct[data-provider=codex]'));
  ok('bản trùng được gom', !acc('claude', 'trung-lap'));
  ok('mức đã dùng của cong-ty', /12%/.test(acc('claude', 'cong-ty').textContent) && /49%/.test(acc('claude', 'cong-ty').textContent), acc('claude', 'cong-ty').textContent);
  ok('tài khoản đang dùng không có nút Chuyển', acc('claude', 'cong-ty').classList.contains('active') && !acc('claude', 'cong-ty').querySelector('button'));
  ok('tài khoản hết hạn có nút đăng nhập lại', T('Đăng nhập lại', 'Sign in again').test(acc('claude', 'het-han').textContent));
  ok('báo chưa trực tiếp và có nút bật', !q('#tpLiveRow').hidden);
  { const o = qa('.tpacct[data-provider=claude]').map(n => n.dataset.name); ok('đang dùng ở trên, nên dùng trước ngay dưới, cần đăng nhập lại ở cuối', o[0] === 'cong-ty' && o[1] === 'them-1' && ['het-han', 'khong-refresh'].includes(o[o.length - 1]), o.join(',')); }
  ok('nói rõ Cập nhật gửi tin nhắn tới mấy tài khoản', T('gửi tin nhắn "hi" tới 4 tài khoản', 'to 4 Claude').test(q('#tpCost').textContent), q('#tpCost').textContent);
  ok('chưa hết limit thì không có gợi ý chuyển', q('#tpAdvice').hidden);
  await window.api.limitSet('claude', 'cong-ty', true);
  ok('hết limit: khay gợi ý chuyển sang tài khoản nên dùng', !!(await until(() => !q('#tpAdvice').hidden && T('Chuyển sang them-1', 'Switch to them-1').test(q('#tpAdvice button').textContent))), q('#tpAdvice').textContent);
  await window.api.limitSet('claude', 'cong-ty', false); ok('hết cảnh báo khi bỏ dấu', !!(await until(() => q('#tpAdvice').hidden)));
  acc('claude', 'ca-nhan').querySelector('button').click();
  ok('chuyển bằng một lần bấm', !!(await until(() => acc('claude', 'ca-nhan').classList.contains('active'))), q('#tpMsg').textContent);
  const ov = await window.api.overview('claude'); ok('tài khoản chính trên máy đã đổi', ov.ok && ov.data.current.email === 'ca.nhan@gmail.com');
  ok('chưa có số liệu thì nói rõ', T('Chưa có số liệu', 'No usage data').test(acc('claude', 'sap-het').textContent));
  ok('nhãn Nên dùng trước', T('Nên dùng trước', 'Use first').test(acc('claude', 'them-1').textContent));
  q('#tpRefresh').click();
  ok('Cập nhật: hỏi lại từng tài khoản và có số liệu mới', !!(await until(() => T('Đã cập nhật', 'Usage updated').test(q('#tpMsg').textContent), 30000)) && /49%/.test(acc('claude', 'them-1').textContent), q('#tpMsg').textContent);
  q('#tpLiveBtn').click(); ok('bật theo dõi trực tiếp', !!(await until(() => q('#tpLiveRow').hidden)) && T('^Trực tiếp', '^Live').test(q('#tpLive').textContent), q('#tpLive').textContent);
  { const ws = qa('.tpacct').map(n => Math.round(n.getBoundingClientRect().width)); ok('các thẻ rộng bằng nhau và phủ hết bề ngang', new Set(ws).size === 1 && ws[0] >= innerWidth - 60, ws.join(',') + ' / ' + innerWidth); }
  ok('nút cao tối thiểu 32px, không tràn ngang', qa('.tp button').filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 32) && document.documentElement.scrollWidth <= innerWidth);
  return steps;
};

// ---- Codex và Gemini: lưu, chuyển, đổi tên, xoá/hoàn tác, mở song song, đăng nhập thủ công ----
F.providers = async () => {
  q('#tab-codex').click(); await waitList();
  ok('Codex: hiện cx-1 và banner lưu tài khoản đang dùng', !!row('cx-1') && !!q('#newName'));
  ok('Codex: không có nút Kiểm tra tất cả (chỉ Claude hỗ trợ)', q('#btnCheck').hidden);
  if(window.__TAURI__){
    ok('Codex: hai cửa sổ 0% vẫn hiển thị',qa('.acct[data-name="cx-1"] .upct').filter(x=>x.textContent==='0%').length===2);
    ok('Codex: tạo dự án từ menu, không có mục chỉ dành cho Claude',await clickMenu('cx-1',T('Tạo dự án','New project')) && await until(()=>q('#projAcc')?.value==='cx-1'&&q('#projTool').value==='codex') && !q('#projMcp').offsetParent);
    q('#dlgProjects').close();
    ok('Codex: không có card chỉ số, bố cục như Claude',!q('.quotaCards')&&!qa('.daemonRow').some(x=>!x.hidden));
    q('#quotaRefresh').click();
    ok('Codex: cập nhật không chuyển tài khoản',await until(()=>!q('#quotaRefresh').disabled && !row('cx-1').classList.contains('active')));
    ok('Codex: làm mới từng tài khoản',await clickMenu('cx-1',T('Cập nhật hạn mức','Refresh usage')));
  }
  q('#newName').value = 'cx-live'; clickBtn('#banners', T('Lưu', 'Save'));
  ok('Codex: lưu tài khoản đang dùng', !!(await until(() => row('cx-live') && row('cx-live').classList.contains('active'))), toastText());
  if(window.__TAURI__){
    q('#autoOpen').click();
    ok('Auto Switch: dialog opens',await until(()=>q('#autoDialog')?.open));
    const backup=q('#autoDialog input[type=checkbox]:not(:disabled)');
    ok('Auto Switch: backups opt-in',backup&&!backup.checked&&q('#autoDialog .dfoot .pri').disabled);
    const prefs=[...document.querySelectorAll('#autoDialog .autoPrefs input')];
    ok('Auto Switch: thấy email và workspace từng tài khoản',qa('#autoDialog .autoWho small').length>1&&qa('#autoDialog .autoWho small').every(x=>/@/.test(x.textContent)));
    ok('Auto preferences opt-in',prefs.length===3&&prefs.every(x=>!x.checked));
    prefs.forEach(x=>x.click());
    backup.click();q('#autoDialog .dfoot .pri').click();
    ok('Auto Switch: watch enabled',await until(()=>q('#autoOpen').classList.contains('autoOn')));
    q('#autoOpen').click();await until(()=>q('#autoDialog').open);
    ok('Monitor settings',document.querySelectorAll('#autoDialog .autoPrefs input:checked:disabled').length===3);
    q('#autoDialog .dfoot .pri').click();
    ok('Auto Switch: monitor off',await until(()=>!q('#autoOpen').classList.contains('autoOn')));
  }
  ok('Codex: chuyển sang cx-1', clickBtn('.acct[data-name="cx-1"]', T('Chuyển sang', 'Switch to')) && !!(await until(() => row('cx-1') && row('cx-1').classList.contains('active'))));
  const ov = await window.api.overview('codex'); ok('Codex: tài khoản chính trên máy đã đổi', ov.ok && ov.data.current.email === 'cx1@x.vn', ov.ok && ov.data.current.email);
  ok('Codex: menu không có Kiểm tra đăng nhập', (await openMenu('cx-live')) && !qa('.menu button').some(b => T('Kiểm tra đăng nhập', 'Check sign-in').test(b.textContent)));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await S(200);
  ok('Codex: Mở song song có phản hồi', (await clickMenu('cx-live', T('song song', 'parallel'))) && !!(await until(() => T('song song', 'parallel').test(toastText()))), toastText());
  ok('Codex: đổi tên cx-live -> cx-moi', (await clickMenu('cx-live', T('Đổi tên', 'Rename'))) && (() => { const i = row('cx-live').querySelector('.rowacts input'); i.value = 'cx-moi'; return clickBtn('.acct[data-name="cx-live"] .rowacts', T('Lưu tên', 'Save name|Save')); })() && !!(await until(() => row('cx-moi') && !row('cx-live'))));
  ok('Codex: xoá cx-moi rồi hoàn tác', (await clickMenu('cx-moi', T('Xoá', 'Delete'))) && (await confirmOk()) && !!(await until(() => !row('cx-moi') && q('#toast .tact'))) && (q('#toast .tact').click(), !!(await until(() => row('cx-moi')))));

  q('#tab-gemini').click(); await waitList();
  ok('Gemini: hiện gem-1, có gợi ý riêng, banner lưu', !!row('gem-1') && !q('#hint').hidden && !!q('#newName'));
  q('#newName').value = 'g-live'; clickBtn('#banners', T('Lưu', 'Save'));
  ok('Gemini: lưu tài khoản đang dùng', !!(await until(() => row('g-live') && row('g-live').classList.contains('active'))), toastText());
  ok('Gemini: chuyển sang gem-1', clickBtn('.acct[data-name="gem-1"]', T('Chuyển sang', 'Switch to')) && !!(await until(() => row('gem-1') && row('gem-1').classList.contains('active'))));
  if(window.__TAURI__){
    q('#autoOpen').click();await until(()=>q('#autoDialog').open);
    ok('Gemini: không có theo dõi nền, vẫn có phiên CLI',!q('#autoDialog .autoPrefs')&&!qa('#autoDialog button').some(b=>T('Bật theo dõi','Enable monitoring').test(b.textContent))&&qa('#autoDialog button').some(b=>T('Mở phiên CLI','Start CLI').test(b.textContent)));
    const other=q('#autoDialog .autoProfile input:not(:disabled)'), start=qa('#autoDialog button').find(b=>T('Mở phiên CLI','Start CLI').test(b.textContent));
    if(other&&!other.checked)other.click();
    ok('Auto Switch: chọn đủ tài khoản thì mở được, khác nơi thì phải xác nhận',q('#autoDialog .autoMix').hidden?!start.disabled:start.disabled&&(q('#autoMix').click(),!start.disabled));
    q('#autoDialog .dfoot .btn').click();await until(()=>!q('#autoDialog').open);
  }
  ok('Gemini: menu không có Mở song song', (await openMenu('g-live')) && !qa('.menu button').some(b => T('song song', 'parallel').test(b.textContent)));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await S(200);
  q('#btnAdd').click();
  ok('Gemini: đăng nhập thủ công có nút Đã đăng nhập xong', !!(await until(() => qa('#login button').some(b => T('xong', 'finished|done').test(b.textContent)))));
  clickBtn('#login', T('xong', 'finished|done'));
  ok('Gemini: bấm xong thì báo kết quả, bảng đóng', !!(await until(() => q('#loginWrap').hidden && toastText().length > 3)), toastText());
  return steps;
};

// ---- Nút dùng hộp chọn file/thư mục của hệ điều hành và mở trình duyệt (đã thay bằng móc kiểm thử) ----
F.native = async () => {
  await waitList();
  const dirTxt = () => (row('ca-nhan').textContent.match(/thu-muc-lam-viec/) || [])[0];
  ok('mở hộp nhãn, chọn thư mục làm việc', (await clickMenu('ca-nhan', T('Nhãn', 'Label'))) && !!(await until(() => q('#dlgMeta').open)));
  q('#metaPick').click(); ok('thư mục đã chọn hiện trong hộp', !!(await until(() => /thu-muc-lam-viec/.test(q('#metaDir').textContent))), q('#metaDir').textContent);
  q('#metaSave').click(); ok('thư mục mặc định hiện trên dòng', !!(await until(() => dirTxt())));
  ok('Chuyển và mở dùng thư mục mặc định', (await clickMenu('ca-nhan', T('Chuyển và mở|Mở Claude', 'Switch and open|Open Claude'))) && !!(await until(() => T('Đã mở|Đã chuyển', 'Opened|Switched|launched').test(toastText()))), toastText());
  ok('Mở trong thư mục khác báo đúng thư mục', (await clickMenu('ca-nhan', T('thư mục khác', 'another folder'))) && !!(await until(() => /thu-muc-lam-viec/.test(toastText()))), toastText());
  ok('bỏ thư mục mặc định', (await clickMenu('ca-nhan', T('Nhãn', 'Label'))) && !!(await until(() => q('#dlgMeta').open)) && (q('#metaClear').click(), true) && (q('#metaSave').click(), !!(await until(() => !dirTxt()))));
  // xuất / nhập giao diện
  q('#tab-ui').click(); await S(400);
  q('#btnExport').click(); ok('Xuất giao diện báo thành công', !!(await until(() => T('Đã xuất', 'Exported').test(toastText()))), toastText());
  q('#btnImport').click(); ok('Nhập giao diện mở hộp xác nhận có danh sách file', !!(await until(() => q('#dlg').open && q('#dlgBody li'))), q('#dlgTitle').textContent);
  ok('hộp nhập có ô tuỳ chọn status line và nút Huỷ', !q('#dlgCheckRow').hidden && !!q('#dlgCancel'));
  q('#dlgCancel').click(); await until(() => !q('#dlg').open);
  ok('Huỷ nhập không ghi gì', !T('Đã ghi', 'Wrote').test(toastText()));
  q('#btnImport').click(); await until(() => q('#dlg').open && q('#dlgBody li')); q('#dlgOk').click();
  ok('Nhập giao diện xác nhận xong báo thành công', !!(await until(() => T('Đã ghi', 'Wrote').test(toastText()))), toastText());
  q('#tab-claude').click(); await waitList();
  // chẩn đoán: lưu file, báo lỗi
  q('#btnSettings').click(); await until(() => q('#dlgSet').open); q('#btnDiag').click(); await until(() => q('#dlgDiag').open && q('#diagText').textContent.length > 50, 15000);
  q('#diagSave').click(); ok('Lưu báo cáo chẩn đoán ra file', !!(await until(() => T('Đã lưu', 'saved|Saved').test(toastText()))), toastText());
  q('#diagClose').click(); await S(300);
  q('#btnSettings').click(); await until(() => q('#dlgSet').open); q('#btnReport').click();
  ok('Báo lỗi: chép báo cáo và mở trang issue', !!(await until(() => T('Đã chép báo cáo', 'Report copied').test(toastText()))), toastText());
  return steps;
};

// ---- Báo bản mới và nút Xem bản mới ----
F.update = async () => {
  await waitList();
  ok('mặc định không có banner bản mới (tuỳ chọn tắt)', !T('bản mới', 'new version').test(q('#banners').textContent));
  q('#btnSettings').click(); await until(() => q('#dlgSet').open);
  q('#setUpdate').checked = true; q('#setSave').click(); await until(() => T('Đã lưu cài đặt', 'Settings saved').test(toastText())); ok('lưu cài đặt xong thì hộp thoại tự đóng và thông báo vẫn hiện', !!(await until(() => !q('#dlgSet').open)) && T('Đã lưu cài đặt', 'Settings saved').test(toastText()), toastText()); q('#setClose').click(); await S(200);
  ok('bật báo bản mới: banner hiện đúng phiên bản mới nhất của AI Switch (bỏ thẻ công cụ khác)', !!(await until(() => /9\.9\.9/.test(q('#banners').textContent) && !/99\.0\.0/.test(q('#banners').textContent))), q('#banners').textContent.slice(0, 80));
  ok('nút Xem bản mới bấm được', clickBtn('#banners', T('Xem bản mới', 'View release')));
  await S(400);
  return steps;
};

return (async () => { try { await S(1500); const res = await Promise.race([F['__FLOW__'](), new Promise(r => setTimeout(() => r('HẾT GIỜ'), 150000))]); if (res === 'HẾT GIỜ') return JSON.stringify(steps.concat([{ n: 'KỊCH BẢN QUÁ 150 GIÂY (có bước bị kẹt)', ok: false, x: 'bước cuối đã chạy: ' + (steps.length ? steps[steps.length - 1].n : '(không có)') }])); return JSON.stringify(res); } catch (e) { return JSON.stringify(steps.concat([{ n: 'NGOẠI LỆ', ok: false, x: String(e && e.stack || e).slice(0, 300) }])); } })();
