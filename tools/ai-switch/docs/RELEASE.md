# AI Switch: quy trình phát hành

Dành cho người phát hành (xem thêm `HANDOVER.md`).

## Trước khi phát hành

1. **Cập nhật phiên bản** theo SemVer trong `package.json` và thêm mục `## x.y.z - YYYY-MM-DD` vào đầu `CHANGELOG.md`.
2. `npm test` phải qua toàn bộ.
3. `node scripts/contrast.js` phải báo "Tất cả đạt" nếu có đổi màu.
4. `npm run release:check` (không thẻ) phải đạt.
5. **Thử trên máy thật** theo `HANDOVER.md` mục 8, đặc biệt nếu đổi health check hoặc đăng nhập. Ghi phiên bản Claude Code đã thử; nếu khác `2.1.x`, cập nhật `compat.js: TESTED` sau khi thử.

## Dựng và tự kiểm tra

```
npm ci
npm run dist:win        # Windows: dist/AI-Switch-Setup-<phiên bản>.exe
npm run smoke           # mở bản ĐÓNG GÓI với dữ liệu giả, đọc lại giao diện
```

`npm run smoke` chặn đúng loại lỗi mà chạy từ mã nguồn không thấy (ví dụ thiếu file trong gói làm ứng dụng chết ngay khi mở, như đã xảy ra với `health.js`). Nó cần máy có màn hình. Nếu thất bại, **không phát hành**.

macOS: `npm run dist:mac` chỉ chạy được trên macOS; chưa có quy trình đã kiểm chứng (xem "Việc chưa làm").

## Phát hành qua Codemagic

1. Merge vào `main`.
2. Gắn thẻ `ai-switch-v<phiên bản>` (ví dụ `ai-switch-v0.2.0`) và đẩy thẻ. Codemagic chạy: `npm ci`, `npm test`, `npm run release:check` (thẻ phải khớp `package.json` và có mục CHANGELOG), `npm run dist:win`, `npm run smoke`. Tệp `.exe` là artifact.
3. Tải artifact, kiểm tra SHA256, đưa lên nơi team chia sẻ, kèm đoạn trích CHANGELOG và `docs/GUIDE.md`.

Cấu hình ở `codemagic.yaml` (gốc repo). **Chưa từng chạy trên Codemagic**: lần đầu cần thêm repo vào Codemagic, kiểm tra YAML bằng trình soạn của nó, và xác nhận máy `windows_x2` chạy được bước smoke (cần cửa sổ để chụp).

## Việc chưa làm (cần thứ bên ngoài)

| Việc | Cần |
|---|---|
| **Ký số Windows** (hết cảnh báo SmartScreen) | Chứng chỉ ký mã; khai báo `CSC_LINK`, `CSC_KEY_PASSWORD` trong nhóm biến Codemagic, bỏ `CSC_IDENTITY_AUTO_DISCOVERY` |
| **macOS** (dmg, ký, notarize) | Máy Mac hoặc Codemagic Mac; chứng chỉ Developer ID + tài khoản Apple để notarize. Claude Code trên Mac lưu token trong Keychain nên chưa hỗ trợ |
| **Tự cập nhật** (`electron-updater`) | Nơi lưu bản phát hành có thể tải (GitHub Releases công khai hoặc máy chủ riêng) và bản đã ký |
| **Rà điều khoản** của Anthropic, OpenAI, Google về việc chép file đăng nhập | Người có thẩm quyền của công ty |
| **Mã hoá profile khi lưu** (`safeStorage`) | Quyết định bỏ tương thích với CLI `cswitch` (dùng chung thư mục profile dạng file thường) |

## Khi phát hiện lỗi sau phát hành

1. Xin người dùng **báo cáo chẩn đoán** (Cài đặt → Báo cáo chẩn đoán); báo cáo đã che dữ liệu nhạy cảm.
2. Tái hiện bằng dữ liệu giả (`AI_SWITCH_HOME`, `AI_SWITCH_ALLOW_TEST_HOOKS=1`, xem HANDOVER).
3. Sửa, thêm test, tăng phiên bản vá (`x.y.z+1`), phát hành lại theo các bước trên.
