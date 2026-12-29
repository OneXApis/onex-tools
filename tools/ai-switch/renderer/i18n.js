'use strict';
(function () {
// Bảng chữ tiếng Việt và tiếng Anh. Thêm ngôn ngữ: thêm một khoá vào DICT.
const DICT = {
  vi: {
    'skip': 'Bỏ qua tới nội dung', 'tabs.label': 'Chọn công cụ', 'tabs.sync': 'Đồng bộ giao diện',
    'set.theme': 'Giao diện', 'theme.auto': 'Theo thiết bị', 'theme.light': 'Sáng', 'theme.dark': 'Tối', 'set.lang': 'Ngôn ngữ',
    'now.in': 'Đang đăng nhập:', 'now.plan': '(gói {plan})',
    'now.none': 'Chưa đăng nhập {label} trên máy này. Hãy đăng nhập bằng công cụ dòng lệnh hoặc bấm "Thêm tài khoản mới".',
    'now.unsaved': 'Tài khoản này chưa được lưu. Lưu ngay',
    'warn.claude': 'Có phiên Claude đang chạy. "Mở song song" không ảnh hưởng chúng. Nếu đổi tài khoản chính, hãy thoát các phiên đó trước.',
    'list.title': 'Tài khoản đã lưu', 'btn.add': 'Thêm tài khoản mới',
    'hint.parallel': '"Mở song song" chạy tài khoản này trong cửa sổ riêng, không đổi tài khoản chính của máy.',
    'hint.gemini': 'Gemini CLI chưa hỗ trợ mở song song: mỗi lần chỉ dùng một tài khoản. Hãy thoát hết phiên Gemini trước khi chuyển.',
    'empty.title': 'Chưa có tài khoản nào được lưu',
    'empty.1': 'Bấm "Thêm tài khoản mới" để đăng nhập {name} ngay trong ứng dụng.',
    'empty.2': 'Đặt tên cho tài khoản rồi bấm "Lưu profile".',
    'empty.3': 'Lặp lại với tài khoản khác, rồi bấm "Chuyển sang" khi cần đổi.',
    'card.badge': 'Đang dùng', 'card.plan': 'gói {plan}', 'card.saved': 'lưu {age}',
    'age.unknown': 'chưa rõ', 'age.now': 'vừa xong', 'age.min': '{n} phút trước', 'age.hour': '{n} giờ trước', 'age.day': '{n} ngày trước',
    'act.switch': 'Chuyển sang', 'act.inuse': 'Đang dùng', 'act.launch': 'Chuyển và mở {label}', 'act.parallel': 'Mở song song',
    'act.rename': 'Đổi tên', 'act.delete': 'Xoá', 'act.cancel': 'Huỷ', 'act.savename': 'Lưu tên',
    'aria.rename': 'Đổi tên profile {name}', 'aria.delete': 'Xoá profile {name}', 'aria.newname': 'Tên mới cho profile {name}', 'aria.profilename': 'Tên profile',
    'save.title': 'Đã đăng nhập sẵn trên máy? Lưu tài khoản đang dùng', 'save.placeholder': 'Ví dụ: cong-ty, ca-nhan',
    'save.help.name': 'Tên gồm chữ, số, dấu gạch ngang hoặc gạch dưới, tối đa 64 ký tự.',
    'save.btn': 'Lưu profile', 'save.sync': 'Cập nhật phiên đăng nhập',
    'save.help.sync': '"Cập nhật phiên đăng nhập" lưu lại phiên mới nhất của tài khoản đang dùng, hoặc tạo profile nếu đó là tài khoản mới.',
    'save.needname': 'Hãy nhập tên cho profile trước khi lưu.',
    'login.waiting': 'Đang chờ bạn đăng nhập {label}…', 'login.manual': 'Đăng nhập {label}',
    'login.isolated': 'Tài khoản này đăng nhập riêng, không làm đổi tài khoản đang dùng của máy.',
    'login.steps.claude.1': 'Trong cửa sổ vừa mở, làm theo hướng dẫn của Claude Code: chọn giao diện, rồi chọn đăng nhập bằng tài khoản Claude (trình duyệt sẽ mở ra).',
    'login.steps.claude.2': 'Đăng nhập xong thì quay lại đây, ứng dụng tự nhận ra.',
    'login.steps.codex.1': 'Trong cửa sổ vừa mở, trình duyệt sẽ mở trang đăng nhập ChatGPT. Hãy đăng nhập ở đó.',
    'login.steps.codex.2': 'Xong thì quay lại đây, ứng dụng tự nhận ra.',
    'login.steps.gemini.1': 'Trong cửa sổ vừa mở, chọn đăng nhập bằng Google và hoàn tất trong trình duyệt.',
    'login.steps.gemini.2': 'Gemini CLI chưa hỗ trợ đăng nhập riêng, nên tài khoản này sẽ thành tài khoản đang dùng của máy. Xong thì bấm nút bên dưới.',
    'login.finished': 'Tôi đã đăng nhập xong', 'login.signedin': 'Đã đăng nhập:', 'login.namelabel': 'Đặt tên để lưu',
    'login.timeout': 'Hết thời gian chờ đăng nhập. Hãy thử lại.', 'login.nonew': 'Chưa thấy đăng nhập mới.',
    'toast.switched': "Đã chuyển sang '{name}'. Mở lại công cụ để áp dụng.", 'toast.launched': 'Đã chuyển tài khoản và mở cửa sổ mới', 'toast.parallel': 'Đã mở cửa sổ song song',
    'toast.removed': "Đã xoá '{name}'", 'toast.renamed': 'Đã đổi tên', 'toast.saved': "Đã lưu '{name}'", 'toast.savedFull': "Đã lưu '{name}' ({email})", 'toast.savedSync': 'Đã lưu tài khoản ({name})',
    'toast.updated': "Đã cập nhật phiên đăng nhập cho '{name}'", 'toast.created': "Tài khoản mới: đã tạo profile '{name}'", 'toast.skipped': 'Chưa có gì để lưu',
    'sync.title': 'Đồng bộ giao diện giữa hai máy', 'sync.sub': 'Mang cách hiển thị Claude Code của bạn sang máy khác trong hai bước.',
    'sync.1': '1. Xuất từ máy này', 'sync.1d': 'Gồm status line, bảng Ticket & Deploy và theme. Không gồm phiên đăng nhập, cấu hình riêng tư hay dữ liệu ticket.', 'sync.export': 'Xuất ra file',
    'sync.2': '2. Nhập vào máy kia', 'sync.2d': 'Ứng dụng cho bạn xem danh sách file sẽ ghi và hỏi xác nhận. File cũ được sao lưu với đuôi .bak.', 'sync.import': 'Nhập từ file',
    'toast.exported': 'Đã xuất {n} file ra {file}', 'toast.imported': 'Đã ghi {n} file{theme}. Mở lại Claude Code để áp dụng.', 'toast.themepart': ', theme {theme}',
    'err.badProvider': 'Công cụ không hợp lệ.', 'err.badName': 'Tên chỉ gồm chữ, số, _ . - (tối đa 64 ký tự, không bắt đầu bằng dấu chấm).',
    'err.notLoggedIn': 'Chưa đăng nhập {label} trên máy này. Hãy đăng nhập trước.', 'err.noProfile': "Không có profile '{name}'.", 'err.exists': "Profile '{name}' đã tồn tại.",
    'err.noParallel': '{label} chưa hỗ trợ chạy song song.', 'err.badSession': 'Phiên đăng nhập không hợp lệ.', 'err.noOwnLogin': '{label} chưa hỗ trợ đăng nhập riêng trong ứng dụng.',
    'err.noNewLogin': 'Chưa thấy đăng nhập mới. Hãy hoàn tất đăng nhập ở cửa sổ đã mở.', 'err.alreadySaved': "Tài khoản này đã được lưu thành '{name}'.",
    'err.badBundle': 'File không phải bản xuất giao diện hợp lệ.', 'err.badPath': 'Đường dẫn không được phép: {path}', 'err.badContent': 'Nội dung không hợp lệ: {path}',
    'err.tooBig': 'File quá lớn.', 'err.badTheme': 'Theme không hợp lệ.', 'err.outside': 'Đường dẫn ra ngoài thư mục .claude.', 'err.settingsUnreadable': 'Không đọc được settings.json nên không ghi đè.',
    'err.wrongAccount': 'Bạn đã đăng nhập tài khoản khác ({got}). Hãy đăng nhập đúng tài khoản {want}.',
    'health.relogin': 'Cần đăng nhập lại', 'health.check': 'Có thể đã hết hạn',
    'health.reason.noRefresh': 'Thiếu phiên làm mới nên không dùng được nữa.', 'health.reason.corrupt': 'File đăng nhập bị hỏng.', 'health.reason.missing': 'Không còn file đăng nhập.',
    'health.reason.stale': 'Đã {days} ngày chưa cập nhật nên có thể hết hạn. Hãy thử "Chuyển sang"; nếu bị đòi đăng nhập thì đăng nhập lại.',
    'health.chip.relogin': '{n} cần đăng nhập lại', 'health.chip.check': '{n} có thể đã hết hạn', 'dups.chip': '{n} bản lưu trùng',
    'health.note': 'Kiểm tra ngoại tuyến: ứng dụng không gọi máy chủ nên chỉ chắc chắn khi file bị thiếu hoặc hỏng.',
    'act.relogin': 'Đăng nhập lại', 'relogin.title': 'Đăng nhập lại: {name}', 'relogin.want': 'Hãy đăng nhập đúng tài khoản {email}.', 'toast.relogged': "Đã đăng nhập lại '{name}'",
    'dups.btn': 'Dọn bản trùng', 'dups.title': 'Xoá {n} bản lưu trùng?',
    'dups.body': 'Giữ bản đang dùng hoặc mới nhất, xoá các bản còn lại:', 'dups.line': "{email}: giữ '{keep}', xoá {remove}", 'toast.deduped': 'Đã dọn {n} bản trùng', 'card.also': 'Cũng lưu thành: {names}',
    'unsaved.text': 'Tài khoản đang dùng ({email}) chưa được lưu. Đặt tên và lưu để chuyển lại sau này.',
    'del.title': "Xoá profile '{name}'?", 'del.body': 'Chỉ xoá bản lưu của công cụ này. Tài khoản trên máy và trên dịch vụ không bị ảnh hưởng.',
    'import.title': 'Ghi {n} file vào thư mục .claude?', 'import.theme': 'Sẽ đặt theme {theme}.', 'import.statusline': 'Đặt cả status line nếu chưa có', 'import.backup': 'File cũ được sao lưu với đuôi .bak-<thời gian>.', 'act.import': 'Nhập',
    'err.noTerminal': 'Mở terminal tự động mới hỗ trợ Windows và macOS.',
  },
  en: {
    'skip': 'Skip to content', 'tabs.label': 'Choose a tool', 'tabs.sync': 'Sync appearance',
    'set.theme': 'Theme', 'theme.auto': 'System', 'theme.light': 'Light', 'theme.dark': 'Dark', 'set.lang': 'Language',
    'now.in': 'Signed in:', 'now.plan': '({plan} plan)',
    'now.none': 'Not signed in to {label} on this computer. Sign in with the command-line tool, or press "Add new account".',
    'now.unsaved': "This account isn't saved yet. Save it",
    'warn.claude': 'A Claude session is running. "Open in parallel" does not affect it. If you switch the main account, quit those sessions first.',
    'list.title': 'Saved accounts', 'btn.add': 'Add new account',
    'hint.parallel': '"Open in parallel" runs this account in its own window without changing the main account.',
    'hint.gemini': "Gemini CLI can't run in parallel: one account at a time. Quit all Gemini sessions before switching.",
    'empty.title': 'No accounts saved yet',
    'empty.1': 'Press "Add new account" to sign in to {name} right here.',
    'empty.2': 'Name the account and press "Save profile".',
    'empty.3': 'Repeat with another account, then press "Switch to" whenever you want to change.',
    'card.badge': 'In use', 'card.plan': '{plan} plan', 'card.saved': 'saved {age}',
    'age.unknown': 'unknown', 'age.now': 'just now', 'age.min': '{n} min ago', 'age.hour': '{n} h ago', 'age.day': '{n} d ago',
    'act.switch': 'Switch to', 'act.inuse': 'In use', 'act.launch': 'Switch and open {label}', 'act.parallel': 'Open in parallel',
    'act.rename': 'Rename', 'act.delete': 'Delete', 'act.cancel': 'Cancel', 'act.savename': 'Save name',
    'aria.rename': 'Rename profile {name}', 'aria.delete': 'Delete profile {name}', 'aria.newname': 'New name for profile {name}', 'aria.profilename': 'Profile name',
    'save.title': 'Already signed in on this computer? Save the current account', 'save.placeholder': 'e.g. work, personal',
    'save.help.name': 'Letters, numbers, hyphen or underscore, up to 64 characters.',
    'save.btn': 'Save profile', 'save.sync': 'Refresh sign-in',
    'save.help.sync': '"Refresh sign-in" stores the latest session of the current account, or creates a profile if it is a new account.',
    'save.needname': 'Enter a name for the profile before saving.',
    'login.waiting': 'Waiting for you to sign in to {label}…', 'login.manual': 'Sign in to {label}',
    'login.isolated': "This account signs in separately and doesn't change the account in use on this computer.",
    'login.steps.claude.1': 'In the window that just opened, follow the Claude Code prompts: pick a theme, then choose to sign in with your Claude account (a browser will open).',
    'login.steps.claude.2': 'When you are signed in, come back here. The app detects it automatically.',
    'login.steps.codex.1': 'In the window that just opened, a browser opens the ChatGPT sign-in page. Sign in there.',
    'login.steps.codex.2': 'When done, come back here. The app detects it automatically.',
    'login.steps.gemini.1': 'In the window that just opened, choose to sign in with Google and finish in the browser.',
    'login.steps.gemini.2': "Gemini CLI can't sign in separately, so this account becomes the one in use on this computer. Press the button below when you're done.",
    'login.finished': "I've finished signing in", 'login.signedin': 'Signed in:', 'login.namelabel': 'Name it to save',
    'login.timeout': 'Sign-in timed out. Please try again.', 'login.nonew': 'No new sign-in found yet.',
    'toast.switched': "Switched to '{name}'. Reopen the tool to apply.", 'toast.launched': 'Switched account and opened a new window', 'toast.parallel': 'Opened a parallel window',
    'toast.removed': "Deleted '{name}'", 'toast.renamed': 'Renamed', 'toast.saved': "Saved '{name}'", 'toast.savedFull': "Saved '{name}' ({email})", 'toast.savedSync': 'Account saved ({name})',
    'toast.updated': "Updated sign-in for '{name}'", 'toast.created': "New account: created profile '{name}'", 'toast.skipped': 'Nothing to save',
    'sync.title': 'Sync appearance between two computers', 'sync.sub': 'Move your Claude Code look to another computer in two steps.',
    'sync.1': '1. Export from this computer', 'sync.1d': 'Includes the status line, the Ticket & Deploy panel and the theme. No sign-ins, private settings or ticket data.', 'sync.export': 'Export to file',
    'sync.2': '2. Import on the other computer', 'sync.2d': 'The app lists the files it will write and asks you to confirm. Old files are backed up with a .bak suffix.', 'sync.import': 'Import from file',
    'toast.exported': 'Exported {n} files to {file}', 'toast.imported': 'Wrote {n} files{theme}. Reopen Claude Code to apply.', 'toast.themepart': ', theme {theme}',
    'err.badProvider': 'Invalid tool.', 'err.badName': 'Use letters, numbers, _ . - only (up to 64 characters, not starting with a dot).',
    'err.notLoggedIn': 'Not signed in to {label} on this computer. Please sign in first.', 'err.noProfile': "There is no profile '{name}'.", 'err.exists': "Profile '{name}' already exists.",
    'err.noParallel': '{label} does not support running in parallel.', 'err.badSession': 'Invalid sign-in session.', 'err.noOwnLogin': '{label} does not support separate sign-in inside the app.',
    'err.noNewLogin': 'No new sign-in found. Finish signing in in the window that opened.', 'err.alreadySaved': "This account is already saved as '{name}'.",
    'err.badBundle': 'This file is not a valid appearance export.', 'err.badPath': 'Path not allowed: {path}', 'err.badContent': 'Invalid content: {path}',
    'err.tooBig': 'File is too large.', 'err.badTheme': 'Invalid theme.', 'err.outside': 'Path is outside the .claude folder.', 'err.settingsUnreadable': "Couldn't read settings.json, so it was not overwritten.",
    'err.wrongAccount': 'You signed in with a different account ({got}). Please sign in with {want}.',
    'health.relogin': 'Sign-in needed', 'health.check': 'May have expired',
    'health.reason.noRefresh': 'The refresh session is missing, so it can no longer be used.', 'health.reason.corrupt': 'The sign-in file is damaged.', 'health.reason.missing': 'The sign-in file is missing.',
    'health.reason.stale': 'Not refreshed for {days} days, so it may have expired. Try "Switch to"; if it asks you to sign in, sign in again.',
    'health.chip.relogin': 'Sign-in needed: {n}', 'health.chip.check': 'May have expired: {n}', 'dups.chip': 'Duplicate copies: {n}',
    'health.note': 'Offline check: the app does not contact the server, so it is only certain when the file is missing or damaged.',
    'act.relogin': 'Sign in again', 'relogin.title': 'Sign in again: {name}', 'relogin.want': 'Sign in with exactly {email}.', 'toast.relogged': "Signed in again to '{name}'",
    'dups.btn': 'Remove duplicates', 'dups.title': 'Delete duplicate saved copies ({n})?',
    'dups.body': 'Keeps the one in use or the newest, deletes the rest:', 'dups.line': "{email}: keep '{keep}', delete {remove}", 'toast.deduped': 'Removed duplicate copies: {n}', 'card.also': 'Also saved as: {names}',
    'unsaved.text': "The account in use ({email}) isn't saved yet. Name and save it so you can switch back later.",
    'del.title': "Delete profile '{name}'?", 'del.body': "This only deletes this tool's saved copy. The account on this computer and on the service is not affected.",
    'import.title': 'Write {n} files into the .claude folder?', 'import.theme': 'The theme will be set to {theme}.', 'import.statusline': 'Also set the status line if none exists', 'import.backup': 'Old files are backed up with a .bak-<time> suffix.', 'act.import': 'Import',
    'err.noTerminal': 'Opening a terminal automatically is only supported on Windows and macOS.',
  },
};
const PREFS_KEY = 'aisw.prefs';
const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch { return {}; } })();
let lang = document.documentElement.getAttribute('lang') === 'en' ? 'en' : 'vi';
function t(key, vars) {
  let s = (DICT[lang] && DICT[lang][key]) || DICT.vi[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split('{' + k + '}').join(String(v));
  return s;
}
function savePrefs(p) { Object.assign(prefs, p); try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} }
function setLang(l) { lang = l === 'en' ? 'en' : 'vi'; document.documentElement.setAttribute('lang', lang); savePrefs({ lang }); }
function setTheme(th) {
  const r = document.documentElement;
  if (th === 'light' || th === 'dark') r.setAttribute('data-theme', th); else r.removeAttribute('data-theme');
  savePrefs({ theme: th === 'light' || th === 'dark' ? th : 'auto' });
}
function applyStatic() {
  for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = t(n.getAttribute('data-i18n'));
  for (const n of document.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of n.getAttribute('data-i18n-attr').split(';')) { const [a, k] = pair.split(':'); n.setAttribute(a, t(k)); }
  }
}
window.I18N = { t, setLang, setTheme, applyStatic, get lang() { return lang; }, get theme() { return prefs.theme || 'auto'; } };
})();
