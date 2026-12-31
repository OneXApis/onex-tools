# pr-check

Kiểm tra **trước khi mở PR**: tên nhánh, commit, tiêu đề PR và vài quy tắc trên diff, theo quy trình OneX (`CLAUDE.md` của `onex-erp`).

**Khi nào dùng:** tuỳ chọn. `pr-checks.yml` của `onex-erp` đã kiểm tra tiêu đề `[CODE-n]`, Conventional Commits, `Release-Note`, `check-rules` và khoá số theo ngôn ngữ; `pnpm check:rules` và kỹ năng `self-review` cũng có. `pr-check` chỉ hơn ở chỗ chạy **trước khi push** (bắt lỗi sớm, không chiếm runner) và kiểm tra thêm tên nhánh, `Refs:` và đủ 5 ngôn ngữ theo đường dẫn.

**Lưu ý đã sửa:** CI của `onex-erp` huỷ lượt kiểm tra khi PR đóng **có chủ đích** (giải phóng hai runner tự lưu; `merge-audit` báo PR merge khi check đỏ). Vì vậy thống kê "huỷ/bỏ qua" trên các PR đã merge nhanh không có nghĩa CI hỏng. Đừng dùng tool này như một bản thay thế CI.

## Dùng

Trong thư mục repo, ở nhánh làm việc (không cần cài gì, chỉ cần Node 18+):

```
node <đường dẫn>/tools/pr-check/pr-check.js
node <đường dẫn>/tools/pr-check/pr-check.js --title "[EOS-7] feat(hr): xuất bảng lương"
node <đường dẫn>/tools/pr-check/pr-check.js --run      # chạy thêm lint, check:rules, locale-manager của repo
```

Mã thoát: `0` sạch (có thể có cảnh báo), `1` có lỗi, `2` không đọc được git. `--json` in kết quả cho script. `--base <ref>` đổi nhánh gốc (mặc định `origin/dev`; nhánh `hotfix/…` tự dùng `origin/main`).

## Kiểm tra gì

| Quy tắc | Mức |
|---|---|
| Không commit trực tiếp vào `dev`, `staging`, `main` | lỗi |
| Tên nhánh `<type>/<EOS\|OX>-<số>-<slug>` (slug ASCII, chữ thường) | lỗi |
| Mỗi commit theo Conventional Commits (cho phép tiền tố `[EOS-n]`), loại hợp lệ | lỗi |
| Có `Refs:` hoặc `Closes:` nhắc mã ticket; đứng trên `Co-Authored-By` | lỗi / cảnh báo |
| Commit `feat` hoặc breaking (`!`) có `Release-Note:` bằng một câu rõ ràng | lỗi |
| Tiêu đề PR `[TICKET] type(scope): mô tả` (khi truyền `--title`), in gợi ý từ commit đầu | lỗi |
| Sửa chuỗi giao diện thì phải đụng đủ 5 ngôn ngữ `en, vi, ja, cn, kr` | lỗi |
| Diff thêm `alert/confirm/prompt` gốc, `min-h-screen`, `zodResolver`, `queryKey` viết tay | cảnh báo |

Mặc định **không chạy build, test hay tsc** (chỉ đọc git). `--run` mới chạy lệnh của repo.

## Cấu hình theo repo

Tạo `.pr-check.json` ở gốc repo để đổi quy tắc mặc định, ví dụ:

```json
{ "ticketPrefixes": ["EOS", "OX"], "base": "origin/dev", "releaseNoteFor": ["feat"], "run": ["pnpm lint"] }
```

## Giới hạn

- Chỉ kiểm tra các điều máy kiểm được; không thay `check:rules` hay review. Quy tắc `diff` là phỏng đoán theo dòng thêm vào, có thể báo nhầm (chỉ cảnh báo).
- Kiểm tra 5 ngôn ngữ theo đường dẫn tệp (`i18n/…/<ngôn ngữ>`), không đọc nội dung khoá; dùng `--run` để chạy `locale-manager validate` của repo.
- Đã thử trên 60 commit gần nhất của `onex-erp/dev`: không báo nhầm kiểu tiêu đề squash; tìm thấy 4 commit `feat` thiếu `Release-Note`.
