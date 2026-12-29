# Chuẩn xây dựng tool trong onex-tools

Áp dụng cho mọi tool mới trong `tools/<tên>/` (và để dần đưa tool cũ về cùng chuẩn). Rút ra từ AI Switch: các bài học đã trả giá thật (lỗi đổi tên, test chập chờn, macOS Keychain, CI hết phút) và phép đo thực tế trên Windows. Phần nào là **bắt buộc** thì ghi "phải"; phần còn lại là khuyến nghị.

## 1. Nguyên tắc

1. **Lõi không biết giao diện.** Mọi logic nằm trong một lõi chạy được không cần cửa sổ. CLI và giao diện chỉ là lớp mỏng gọi lõi. Cùng một chức năng chỉ viết một lần.
2. **Dùng được cả CLI và GUI, trên Windows và macOS.** Linux là phần thưởng, không bắt buộc. Tính năng nào chỉ chạy trên một hệ điều hành phải được báo rõ trong giao diện, không để người dùng tự phát hiện.
3. **Không đọc, in, chép hay gửi token/bí mật của người dùng.** Nếu CLI của bên thứ ba đã lưu token (Keychain, file), hãy hỏi CLI đó bằng lệnh chính thức (ví dụ `claude auth status --json`) thay vì tự đọc.
4. **Chưa kiểm chứng thì gọi là thử nghiệm.** Không ghi "hỗ trợ" cho thứ chưa chạy trên máy thật. Ghi rõ trong README, trong giao diện và trong CHANGELOG.
5. **Mỗi nút bấm phải được chạy thử** (e2e đi qua từng nút). Không để nút chết.
6. **Không tự hứa quá khả năng:** báo đúng cái đã kiểm, cái chưa kiểm, và ai cần kiểm tiếp.

## 2. Chọn công nghệ (quyết định đã chốt, xem lại khi điều kiện đổi)

Số đo thực tế trên Windows 11, cùng giao diện (đo 2026-12-30, một máy, chỉ mang tính tham khảo):

| | Electron 45 (AI Switch 0.3.1) | Tauri 2 + Rust (bản thử, dữ liệu giả) |
|---|---|---|
| File chạy | 310 MB sau cài (bộ cài 113 MB) | 3,0 MB (`.exe`) |
| Cửa sổ hiện sau | 2,06 giây | 0,2 giây |
| RAM riêng thực (4 và 7 tiến trình) | 82 MB | 85–89 MB |
| RAM working set | 327 MB | 364–373 MB |

Kết luận: **Tauri thắng về dung lượng và tốc độ mở; RAM gần như bằng nhau trên Windows** vì Tauri dùng WebView2 (Chromium của Edge). Nguồn bên ngoài báo RAM thấp hơn nhiều nhưng đo trên macOS (WKWebView) hoặc từ các bài so sánh không chặt chẽ, nên không áp dụng cho Windows.

Quy tắc chọn:

| Tình huống | Chọn |
|---|---|
| Tool mới cần giao diện, ưu tiên làm nhanh, đội đã quen JavaScript | **Electron** (mặc định hiện tại), theo mẫu AI Switch |
| Dung lượng/tốc độ mở quan trọng (phát cho nhiều người, cài qua mạng yếu) | **Tauri 2**, lõi viết bằng Rust, giao diện web giữ nguyên |
| Chỉ cần dòng lệnh | Một CLI duy nhất (Node hoặc Rust), không dựng giao diện |
| Cần RAM thấp thật | Giao diện native (không dùng web). Việc lớn, làm riêng từng hệ điều hành; chỉ khi có yêu cầu rõ |

**Kết quả thực tế với AI Switch (0.5.0):** đã chuyển Windows sang Tauri + lõi Rust: bộ cài 2,3 MB (từ 113 MB), cài xong 6,3 MB (từ 310 MB), mở sau 0,2 giây (từ khoảng 1–2 giây), RAM không đổi. Giao diện web dùng chung với bản Electron, cầu nối IPC sinh từ `preload.js`, và cùng bộ e2e 132 bước chạy trên cả hai. Mẫu để làm theo: `tools/ai-switch/docs/RUST.md`. macOS vẫn Electron cho đến khi kiểm chứng trên Mac.

## 3. Kiến trúc

```
tools/<tên>/
  core/ (hoặc core.js)   lõi thuần: không import Electron/DOM/Tauri; chỉ nhận đường dẫn và biến môi trường qua tham số
  bin/<tên>.js           CLI mỏng (cùng lõi), có --json và mã thoát cố định
  main.js, preload.js    vỏ Electron (hoặc src-tauri/); chỉ chuyển lời gọi vào lõi
  renderer/              giao diện web (HTML/CSS/JS), không logic nghiệp vụ
  scripts/               smoke, e2e, contrast, release:check, publish-release
  test/                  unit + CLI + e2e + CLI giả
  docs/                  GUIDE, HANDOVER, RELEASE, <OS>-CHECKLIST
```

Quy ước bắt buộc:
- **Lõi nhận phụ thuộc qua tham số** (`makeCore(home, env)`): để test chạy trên thư mục tạm và để giả lập hệ điều hành mà không đụng dữ liệu thật.
- **Kết quả IPC thống nhất:** `{ ok: true, data }` hoặc `{ ok: false, code, params }`. Lỗi là **mã** (`noProfile`, `macManaged`…), không phải câu chữ. Giao diện dịch mã ra câu; CLI map mã ra mã thoát. Có test kiểm mọi mã lỗi đều có câu trong cả hai ngôn ngữ.
- **Mã thoát CLI:** 0 ok, 1 lỗi, 2 sai cách dùng, 3 không thấy, 4 cần đăng nhập lại, 5 đang bận. Mọi lệnh có `--json`.
- **Thao tác phá huỷ phải hoàn tác được** (thùng rác có hạn) hoặc hỏi xác nhận nêu rõ hậu quả.
- **Ghi file nguyên khối** (ghi tạm rồi đổi tên), quyền `0600` cho file nhạy cảm, thư mục `0700`.
- **Đừng đổi tên hay di chuyển thư mục mà bên thứ ba có thể khoá theo đường dẫn** (ví dụ Keychain). Nhãn hiển thị tách khỏi đường dẫn thật.
- **Cổng kiểm thử bằng biến môi trường** (`AI_SWITCH_HOME`, CLI giả…) và **tự gỡ khỏi bản đóng gói** trừ khi bật cờ cho phép.

## 4. Đa nền tảng

- Mỗi khác biệt giữa hệ điều hành là một **cờ năng lực** trong lõi (ví dụ `providers.claude.managed`), không rải `if (process.platform …)` khắp nơi. Giao diện đọc cờ để ẩn/đổi nút.
- Tên lệnh, shell, đường dẫn: dùng cách riêng từng nền tảng và có test (ví dụ `.cmd` trên Windows chạy qua `cmd.exe` với tham số bị giới hạn).
- **Giả lập nền tảng trong test** bằng CLI giả mô phỏng hành vi (ví dụ kiểu Keychain: không có file token mà `auth status` vẫn báo đã đăng nhập). Việc này chặn lỗi logic nhưng **không thay được máy thật**.
- Mỗi hệ điều hành chưa kiểm chứng phải có `docs/<OS>-CHECKLIST.md` cho người có máy chạy từng bước và gửi kết quả (không gửi token). Mẫu: `tools/ai-switch/docs/MAC-CHECKLIST.md`.
- macOS: bản `.dmg` chưa ký bị Gatekeeper chặn (chuột phải → Mở); ghi trong README. Windows: SmartScreen cảnh báo bản chưa ký.

## 5. Kiểm thử bắt buộc (cổng trước khi merge)

| Lớp | Yêu cầu |
|---|---|
| Unit | Lõi, chính sách, định dạng, mã lỗi. Chạy `npm test`, **phải 0 lỗi** (kiểm bằng dòng `fail 0`, không chỉ nhìn tổng) |
| CLI | Mọi lệnh, mã thoát, `--json`, không lộ token |
| E2E giao diện | Đi qua **từng nút** trên ứng dụng thật, dữ liệu giả; chạy cả bản đóng gói |
| Smoke | Ứng dụng đóng gói mở được, tiêu đề đúng |
| Tương phản | WCAG 2.2 AA ở sáng và tối (`scripts/contrast.js`) |
| Phát hành | `release:check`: CHANGELOG có mục, phiên bản khớp thẻ |
| Test không chập chờn | Chạy lặp 3 lần trước khi tin; không dựa vào thời gian thật, thứ tự giây |

Gặp lỗi người dùng báo: **viết test tái hiện trước, rồi mới sửa** (như lỗi đổi tên profile).

## 6. Giao diện

- Tuân `onex-standard:ui-standard` (ISO 9241, WCAG 2.2 AA): nút ≥ 44 px khi cảm ứng, focus rõ, trạng thái bằng chữ + màu, công tắc không tự lưu.
- Sáng/tối/theo hệ thống, tiếng Việt/Anh; test kiểm hai ngôn ngữ đủ khoá như nhau.
- Responsive 320–2560 px; hộp thoại có tiêu đề và chân dính, thân cuộn.
- CSP chặt (`default-src 'none'`, không inline style/script); `contextIsolation` bật, `sandbox` bật.
- Biểu tượng nhà cung cấp: dùng nguồn giấy phép cho phép (CC0/MIT) và ghi chú không liên kết thương hiệu.

## 7. Bảo mật và riêng tư

- Tool chỉ dành cho **tài khoản của chính người dùng**. Đọc điều khoản của nhà cung cấp trước khi phát hành rộng (đặc biệt về dùng lại OAuth token).
- Nhật ký và báo cáo chẩn đoán **che email, đường dẫn người dùng, không có token**; có test.
- Mạng: mặc định không gọi ra ngoài; kiểm tra bản mới là tuỳ chọn tắt/bật; ghi rõ trong README mọi kết nối.
- Chính sách công ty đọc từ file (`policy.json`) để quản trị viên tắt tính năng.

## 8. Phát hành

- Thẻ: `<tên-tool>-vX.Y.Z`; bản đầu/chưa kiểm chứng đánh dấu **prerelease** kèm ghi chú giới hạn.
- Mỗi bản phát hành có file cài cho từng hệ điều hành đã dựng **trên chính hệ điều hành đó**, và `SHA256SUMS-<os>.txt`. Không đẩy bản chưa chạy được lên như bản chính.
- Repo công khai nên dùng được **artifact attestations** của GitHub (miễn phí cho repo công khai; cần runner GitHub-hosted hoặc quy trình tái sử dụng để đạt SLSA L3) để người dùng chạy `gh attestation verify`. Hiện CI GitHub-hosted của tổ chức đang tắt (hết billing), nên chưa bật; ghi vào việc cần làm.
- Ký số (Windows Authenticode, Apple Developer ID + notarize) là việc **chưa làm**; cần chứng chỉ và chi phí do chủ sở hữu quyết định. Cho đến lúc đó README phải hướng dẫn qua cảnh báo.
- CI hiện có: Codemagic (`codemagic.yaml`: `ai-switch-win`, `ai-switch-mac`, `ai-switch-mac-verify`) khi còn phút; repo cá nhân của người phát hành có thể dùng Actions miễn phí nhưng macOS đôi khi không được cấp máy.
- Merge bằng **merge commit**, không squash, không `--admin`.

## 9. Tài liệu bắt buộc cho mỗi tool

`README.md` (cài đặt, dùng, giới hạn thật, quyền riêng tư), `docs/GUIDE.md` (người dùng), `docs/HANDOVER.md` (người bảo trì: kiến trúc, cách chạy test, việc dang dở), `docs/RELEASE.md` (cách dựng và phát hành), `CHANGELOG.md` (Keep a Changelog), và `docs/<OS>-CHECKLIST.md` cho mỗi hệ điều hành chưa kiểm chứng. README gốc của repo có một dòng cho tool.

## 10. Danh sách "xong" cho tool mới

- [ ] Lõi tách khỏi giao diện, `makeCore(home, env)`; không có token trong kết quả công khai
- [ ] CLI có `--json`, mã thoát chuẩn, completions
- [ ] Giao diện theo ui-standard; vi/en đủ khoá; sáng/tối; responsive
- [ ] Unit + CLI + e2e từng nút + smoke + contrast + release:check đều 0 lỗi, chạy lặp 3 lần
- [ ] Hệ điều hành chưa kiểm chứng được ghi là thử nghiệm và có CHECKLIST
- [ ] README đúng sự thật (không nói có file cài khi chưa có); CHANGELOG có mục
- [ ] Bản đóng gói chạy smoke + e2e; có `SHA256SUMS`
- [ ] Đã đọc điều khoản của các dịch vụ tool đụng tới

## 11. Việc còn mở

- Kiểm chứng macOS (đang chờ người có Mac, xem `tools/ai-switch/docs/MAC-CHECKLIST.md`).
- Quyết định có chuyển AI Switch sang Tauri/Rust hay không (mục 2), sau khi macOS xong.
- Bật attestations và ký số khi có chỗ chạy CI và chứng chỉ.
- Công cụ tạo khung tool mới (`tools/_template` hoặc script) để mọi tool bắt đầu từ cùng bố cục: chưa làm.

## Nguồn tham khảo (thứ cấp, chưa kiểm chứng độc lập)

- So sánh Tauri/Electron: [Better Stack](https://betterstack.com/community/guides/scaling-nodejs/tauri-vs-electron-vs-deno-vs-electrobun/), [Hopp](https://dev.to/gethopp/tauri-vs-electron-performance-bundle-size-and-the-real-trade-offs-1el4), [Tauri issue #5889](https://github.com/tauri-apps/tauri/issues/5889) (WebView2 có RAM gần Electron).
- Mẫu lõi dùng chung cho CLI và Tauri: [OpenPawz](https://dev.to/gotham64/openpawz-cli-your-multi-agent-ai-platform-belongs-in-the-terminal-14mm), [Crux](https://redbadger.github.io/crux/part-3/platforms/tauri.html).
- Chuỗi cung ứng: [GitHub artifact attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations), [SLSA Build L3](https://github.blog/enterprise-software/devsecops/enhance-build-security-and-reach-slsa-level-3-with-github-artifact-attestations/).
