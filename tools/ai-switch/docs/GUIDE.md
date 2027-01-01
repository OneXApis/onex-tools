# AI Switch: hướng dẫn sử dụng

Dành cho người dùng cuối. Ứng dụng giúp bạn **lưu nhiều tài khoản Claude Code, Codex, Gemini CLI của chính bạn và chuyển qua lại không phải đăng nhập lại**, kiểm tra tài khoản nào cần đăng nhập lại, và mang giao diện Claude Code sang máy khác.

> Chỉ dùng cho **tài khoản của chính bạn, trên máy của bạn**. Không dùng để dùng chung tài khoản của người khác.

## Auto Switch cho Codex và Gemini

> Có từ bản 0.8.1 (chưa phát hành).

Mở tab Codex, bấm **Auto Switch**, chọn ít nhất một tài khoản dự phòng rồi bấm **Bật theo dõi**. Khi tài khoản đang dùng hết hạn mức, AI Switch đổi tài khoản mặc định trên máy sang tài khoản nên dùng tiếp theo và báo cho bạn.

**Chọn tài khoản nào:** tài khoản đã ghim trước, rồi tài khoản có limit tuần sắp reset, rồi tài khoản đã dùng ít nhất. Danh sách chính, khay và [Dự án](PROJECTS.md) cũng theo thứ tự này. Trước khi chuyển, AI Switch hỏi lại Codex để chắc tài khoản đó còn hạn mức.

**Workspace:** mỗi dòng ghi rõ email và workspace (6 ký tự cuối của mã). Nếu chọn tài khoản thuộc nhiều workspace, bạn phải xác nhận được phép dùng chung nội dung dự án và hội thoại giữa chúng.

**Tuỳ chọn:**
- **Chuyển khi còn 5% hoặc ít hơn:** chuyển sớm sang tài khoản còn trên 5%. Tài khoản cũ không bị ghi là hết hạn mức. Chưa có tài khoản nào như vậy thì dùng tiếp tài khoản hiện tại.
- **Quay lại tài khoản ban đầu sau khi hạn mức được cấp lại.**
- **Tiếp tục theo dõi khi mở lại ứng dụng.**

**Khi có trục trặc, Auto Switch vẫn bật:**
- Mất mạng hoặc Codex chưa trả lời: tự thử lại, giãn dần tới 15 phút một lần.
- Chưa có tài khoản dự phòng còn hạn mức: kiểm tra lại mỗi 5 phút.
- Bạn tự đổi sang tài khoản khác trong nhóm: theo tài khoản mới và coi đó là tài khoản ban đầu.
- Bạn đổi sang tài khoản ngoài nhóm: tạm nghỉ, quay lại nhóm thì chạy tiếp.

Auto Switch chỉ tắt khi bạn bấm **Tắt theo dõi**, thoát hẳn ứng dụng, công ty tắt bằng chính sách, hoặc lúc mở lại mà nhóm đã lưu không còn đủ hai tài khoản.

**Codex đang mở:** Codex Desktop có thể cần mở lại hoặc đăng nhập lại sau khi chuyển. Nếu Codex đang mở dùng email khác, tab Codex hiện một dòng cảnh báo; lệnh `aisw desktop-status --json` cũng cho biết điều này. Codex chỉ cho biết email, nên nếu email đó có nhiều workspace thì bạn cần tự xem workspace trong Codex.

**Nhịp cập nhật:** mỗi lần hỏi hạn mức, ứng dụng chạy một tiến trình Codex ngắn, không gửi prompt. Auto Switch hỏi 5 phút một lần, và mỗi phút khi đã dùng từ 80%. Khi tab Codex đang hiện, tài khoản đang dùng được hỏi 5 phút một lần, tài khoản khác 15 phút một lần. Bấm **Cập nhật hạn mức** để lấy ngay.

**Gemini không có theo dõi nền.** Muốn đọc hạn mức Gemini phải gọi thẳng dịch vụ của Google bằng đăng nhập của Gemini CLI, và [điều khoản của Google](POLICY.md) cấm việc đó. Với Gemini, dùng phiên CLI dưới đây.

**Phiên CLI có nối hội thoại (Codex và Gemini):** chạy trong thư mục dự án, với `chinh` và `phu` là tên profile đã lưu:

```sh
aisw auto -p codex chinh phu
aisw auto -p gemini chinh phu
```

- Nhập mỗi lượt một dòng, `/exit` để thoát. Thêm `-- UUID` ở cuối để nối phiên cũ, thêm `--cross-workspace` nếu các tài khoản thuộc nhiều workspace và bạn được phép dùng chung.
- Chỉ chuyển khi chính CLI báo hết hạn mức; lỗi 429 chung thì không. Lượt lỗi không được gửi lại, vì có thể đã làm xong một phần: hãy kiểm tra trước khi nhập tiếp.
- Với Codex, tắt theo dõi nền trước khi mở phiên CLI.
- `aisw auto-preview -p codex chinh phu` cho biết sẽ chuyển sang tài khoản nào mà không chuyển thật.

Lịch sử 50 lần tự chuyển gần nhất nằm trong hộp thoại Auto Switch, lưu trên máy ở `~/.ai-switch`.

## Cài đặt

Link tải nằm ở đầu [README](../README.md#tải-và-cài).

**Windows:** chạy file `.exe`. Nếu hiện **"Windows đã bảo vệ PC của bạn"** (bản Windows chưa ký số), bấm **Thông tin thêm → Vẫn chạy**, chỉ làm vậy với file tải từ trang Releases của repo. Không cần quyền quản trị. Có lối tắt trên Desktop và Start Menu.

**macOS (chip Apple và Intel):** mở file `.zip`, kéo **AI Switch** vào **Applications** rồi mở. Lần đầu macOS hỏi có chắc muốn mở không: bấm **Open**. Lần đầu mở Claude từ ứng dụng, macOS hỏi quyền điều khiển Terminal: bấm **OK**. Lỡ bấm từ chối thì bật lại ở System Settings → Privacy & Security → Automation.

**Linux:** `.deb`: `sudo apt install ./<file>.deb`. `.AppImage`: `chmod +x <file>` rồi mở. Ứng dụng tự tìm terminal có sẵn; muốn chỉ định thì đặt biến `TERMINAL`. Trên GNOME, khay cần tiện ích AppIndicator.

**Gỡ:** Linux: `sudo apt remove ai-switch` hoặc xoá file AppImage. Windows: Cài đặt → Ứng dụng → AI Switch → Gỡ cài đặt. macOS: tắt **Tự mở cùng máy tính** trong ứng dụng, rồi kéo **AI Switch** từ Applications vào Thùng rác. Trước khi gỡ, nếu đã bật thì bấm **Gỡ hook** và tắt **Theo dõi mức đã dùng trực tiếp** trong Cài đặt. **Các tài khoản đã lưu không bị xoá** (chúng nằm ở `~/.claude-profiles`, `~/.codex-profiles`, `~/.gemini-profiles`). Muốn xoá hẳn thì xoá các thư mục đó.

## Dùng hằng ngày

| Muốn | Làm |
|---|---|
| Thêm một tài khoản mới | **Thêm tài khoản mới** (hoặc Ctrl+N). Trình duyệt mở trang đăng nhập, bạn đăng nhập, ứng dụng tự nhận ra và tự lưu. Không đổi tài khoản đang dùng của máy. |
| Chuyển tài khoản | **Chuyển sang** ở dòng tài khoản. Mở lại Claude Code để áp dụng. |
| Mở một tài khoản khác song song | Menu ⋯ → **Mở song song** (Claude Code, Codex). |
| Đổi tên, xoá | Menu ⋯ → **Đổi tên** / **Xoá**. Xoá chỉ xoá bản lưu của công cụ này, không ảnh hưởng tài khoản thật. |
| Tìm khi có nhiều tài khoản | Ô tìm (Ctrl+F), hiện khi có từ 6 tài khoản. |
| Đổi giao diện sáng/tối, ngôn ngữ | **Cài đặt** ở thanh bên trái dưới cùng. |

**Mẹo:** nếu trình duyệt tự đăng nhập một tài khoản khác khi bạn thêm tài khoản mới, hãy đăng xuất ở trang đăng nhập hoặc mở trang bằng cửa sổ ẩn danh.

## Hiểu các cảnh báo

| Nhãn | Nghĩa | Làm gì |
|---|---|---|
| **Cần đăng nhập lại** (đỏ) | File đăng nhập thiếu/hỏng, đã hết hạn, hoặc máy chủ đã từ chối | Bấm **Đăng nhập lại** (điền sẵn email, chỉ nhận đúng tài khoản đó) |
| **Sắp hết hạn** (vàng) | Còn từ 7 ngày trở xuống | Dùng tài khoản đó một lần (Chuyển sang) để gia hạn, hoặc đăng nhập lại |
| "đăng nhập còn N ngày" | Hạn đăng nhập thật đọc từ file | Không cần làm gì |
| **Kiểm tra: dùng được** (xanh) | Máy chủ vừa xác nhận tài khoản còn dùng được | |

**Hạn đăng nhập** của Claude Code trượt khoảng 28 ngày từ lần làm mới gần nhất: tài khoản không dùng quá lâu sẽ hết hạn. Hạn được đọc từ file, **không gọi máy chủ**, nên chỉ cho biết hạn, không cho biết tài khoản có bị thu hồi phía máy chủ (đổi mật khẩu, đăng xuất mọi nơi, hết gói).

### Kiểm tra thật

**Kiểm tra tất cả** (hoặc menu ⋯ → **Kiểm tra đăng nhập**) gọi Claude một lần với tin nhắn "hi" để máy chủ xác thực thật. Mỗi lần tốn **một lượt rất nhỏ** trong hạn mức của tài khoản đó, và Claude Code có thể làm mới phiên đăng nhập (ứng dụng tự lưu lại). Chỉ chạy khi bạn bấm.
Kết quả: *dùng được*; *đăng nhập tốt nhưng đang hết hạn mức*; *máy chủ từ chối, cần đăng nhập lại*; *chưa kiểm tra được* (lỗi mạng, quá giờ: **không có nghĩa là hỏng**).

## Xem mức đã dùng
- **Trong danh sách:** mỗi tài khoản có thanh % đã dùng và giờ reset. Bấm **Kiểm tra** (hoặc **Kiểm tra tất cả**) để lấy số mới của Claude, tốn một prompt "hi" rất ngắn mỗi tài khoản. Với Codex (từ 0.8.1), số liệu tự cập nhật khi tab đang hiện (xem [nhịp cập nhật](#auto-switch-cho-codex-và-gemini)); bấm **Cập nhật hạn mức** hoặc dùng menu ⋯ để lấy ngay. Việc này không gửi prompt và không đổi tài khoản chính. Nếu hỏi lỗi, ứng dụng giữ số cũ và hiện cảnh báo.
- **Ở khay hệ thống:** bật khay trong Cài đặt, bấm trái vào biểu tượng để mở bảng thao tác nhanh: mức đã dùng của mọi tài khoản, nút **Chuyển sang**, nút **Cập nhật** (gửi một tin nhắn "hi" tới mỗi tài khoản Claude). Khi tài khoản đang dùng hết limit, bảng có nút chuyển sang tài khoản nên dùng. Bấm phải để mở menu như trước. Rê chuột vào biểu tượng để xem nhanh tài khoản đang dùng.
- **Theo dõi trực tiếp:** **Cài đặt → Theo dõi mức đã dùng trực tiếp → Bật** (hoặc nút Bật trong bảng ở khay). Số của tài khoản đang chạy tự cập nhật sau mỗi lượt trả lời mà không tốn prompt. Status line của bạn vẫn như cũ; tắt đi thì trả lại nguyên vẹn. Phiên Claude Code đang mở cần mở lại.
- **Dự báo:** với tài khoản đang chạy, app ước lượng "nhịp này thì hết khoảng 23:00 hôm nay" sau khoảng 30 phút có số liệu. Đây là ước lượng theo nhịp gần đây: chạy nhiều phiên hơn thì hết sớm hơn.
- **Nên dùng trước:** tài khoản có limit tuần sắp reset (trong 24 giờ) mà còn dư được gắn nhãn này, vì phần còn lại sẽ mất khi reset. Nhãn không hiện khi khung 5 giờ đã dùng từ 80% hoặc số liệu cũ hơn 24 giờ; bấm **Kiểm tra** để lấy số mới.
- **Cảnh báo** (khi bật thông báo và app đang chạy): tài khoản đang dùng chạm 90%, hoặc dự báo hết trong 6 giờ tới; và khi tài khoản từng hết limit dùng lại được.
- **Tự mở cùng máy tính:** bật trong Cài đặt để app chạy ẩn ở khay ngay khi đăng nhập máy, không bỏ lỡ cảnh báo.
- Tài khoản không đang chạy chỉ có số của lần kiểm tra gần nhất (xem dòng "Số liệu … trước"). Nếu đổi tài khoản khi phiên Claude cũ còn mở, phiên cũ không được tính nữa để khỏi gán nhầm; mở lại phiên đó bằng `--continue` hoặc `--resume` thì được tính cho tài khoản mới (cần gắn hook). Gemini chưa có số liệu.

## Hết limit thì làm gì?
- **Báo hết limit:** vào **Cài đặt → Gắn hook** (Claude Code). Từ đó khi một lượt chạy báo hết limit, tài khoản đang dùng được gắn nhãn **Hết limit** (tới giờ reset thật nếu biết, không thì khoảng 60 phút) và ứng dụng gợi ý nút **Chuyển sang <tài khoản kế tiếp>**. Hook cũng tự lưu phiên mới nhất khi mở và đóng Claude Code. Gỡ bằng nút **Gỡ hook** ở đúng chỗ đó; hook khác của bạn không bị đụng.
- **Tự chuyển và nối lại cuộc trò chuyện:** mở Claude bằng dòng lệnh `aisw claude <tên>` (cần cài `aisw`). Hết limit thì nó tự chuyển sang tài khoản kế tiếp và chạy lại với `--continue`.
- **Đánh dấu tay:** menu ⋯ của tài khoản → "Đánh dấu hết limit" / "Bỏ đánh dấu" (dùng được cho cả Codex và Gemini).
- Chưa kiểm chứng với limit theo gói thật; nếu hook không nhận ra, đánh dấu tay.

## Gọn gàng khi có nhiều tài khoản
- **Nhãn và ghi chú:** menu ⋯ → "Nhãn và ghi chú…" (ví dụ nhãn "Công ty"). Nhãn hiện cạnh tên và tìm kiếm được.
- **Ghim:** menu ⋯ → "Ghim lên đầu"; tài khoản đang dùng luôn ở trên cùng, rồi tới tài khoản đã ghim.
- **Sắp xếp:** nút "Theo tên / Gần đây" cạnh ô tìm kiếm.
- **Thư mục làm việc:** đặt mặc định cho tài khoản trong "Nhãn và ghi chú…", hoặc chọn một lần bằng "Mở trong thư mục khác…".
- **Xoá nhầm?** Bấm "Hoàn tác" ở thông báo, hoặc "Khôi phục…" ở đầu danh sách. Bản xoá được giữ 30 phút rồi mất hẳn. Trong lúc đó token vẫn nằm trên đĩa.

## Cài đặt tuỳ chọn (Cài đặt → Lưu cài đặt)
- **Báo khi có bản mới:** hỏi trang phát hành công khai trên GitHub mỗi lần mở; không gửi dữ liệu của bạn. Mặc định tắt.
- **Chạy nền ở khay hệ thống:** đóng cửa sổ chỉ thu nhỏ; bấm biểu tượng ở khay để đổi tài khoản. Mặc định tắt.
- **Nhắc trước khi đăng nhập hết hạn:** thông báo của hệ điều hành khi một tài khoản còn ≤ 3 ngày hoặc đã hết hạn. Mặc định bật.
- **Báo lỗi trên GitHub:** chép báo cáo chẩn đoán (đã che) và mở trang tạo issue; bạn dán và đọc lại trước khi gửi.

## Đăng nhập hộ / máy không có trình duyệt
Dùng khi chủ tài khoản không ngồi ở máy này (hoặc máy này không có trình duyệt):
1. "Thêm tài khoản mới" (hoặc "Đăng nhập lại" ở một tài khoản), rồi bấm **"Đăng nhập hộ / máy không có trình duyệt"**.
2. Gửi **liên kết** cho chủ tài khoản. Họ đăng nhập và sao chép **mã** hiện ra.
3. Dán mã vào ô, bấm "Hoàn tất", xem email rồi xác nhận lưu.

Cần biết: máy này sẽ nhận quyền truy cập tài khoản đó, nên chỉ làm khi chủ tài khoản biết và đồng ý (hoặc là tài khoản của chính bạn ở máy khác). Liên kết dùng được khoảng 10 phút và một lần; đừng đăng liên kết hoặc mã nơi công khai. Hiện chỉ hỗ trợ Claude Code. Quản trị viên có thể tắt tính năng này (`disableRemoteLogin`).

## Tài khoản trùng

Nếu thấy chữ "Cũng lưu thành: …" thì cùng một tài khoản đang được lưu dưới nhiều tên. Bấm **Dọn bản trùng**, ứng dụng giữ bản đang dùng (hoặc mới nhất) và hỏi xác nhận trước khi xoá.

## Đồng bộ giao diện Claude Code giữa hai máy

Tab **Đồng bộ**: **Xuất ra file** ở máy này, mang file sang máy kia rồi **Nhập từ file**. File không chứa token, `settings.json` hay dữ liệu ticket. Khi nhập, ứng dụng liệt kê file sẽ ghi và hỏi xác nhận; file cũ được sao lưu với đuôi `.bak`.

## Gặp sự cố?

| Hiện tượng | Thử |
|---|---|
| Báo "Không tìm thấy lệnh claude" | Cài Claude Code trước, rồi mở lại AI Switch |
| Báo phiên bản chưa được thử | Vẫn dùng được; nếu gặp lỗi, gửi báo cáo chẩn đoán |
| "Profile đang được một cửa sổ khác sử dụng" | Đóng cửa sổ Claude đang mở bằng tài khoản đó rồi thử lại |
| Thêm tài khoản mới nhưng ứng dụng không nhận ra | Sau khoảng 40 giây có nút **Thử cách khác**; nếu vẫn không được, gửi báo cáo chẩn đoán |
| Mở ứng dụng lần hai | Chỉ có một cửa sổ; lần mở thứ hai đưa cửa sổ đang có lên trước |

**Gửi báo cáo chẩn đoán:** Cài đặt → **Báo cáo chẩn đoán…** → đọc lại → **Sao chép** hoặc **Lưu ra file**. Báo cáo đã **che token, email và thư mục người dùng**; nó gồm phiên bản ứng dụng và CLI, số lượng tài khoản theo trạng thái, và vài chục dòng nhật ký gần nhất. Hãy đọc lại trước khi gửi.

## Bảo mật cần biết

- Token nằm trong file trên máy bạn (như chính Claude Code, Codex, Gemini CLI lưu). Ứng dụng **không gửi token đi đâu** và không dùng mạng, trừ khi bạn bấm kiểm tra thật (khi đó chính Claude Code gọi máy chủ).
- Đừng gửi thư mục `~/.claude-profiles` hay file xuất giao diện cho người khác.
- Chỉ dùng cho tài khoản của chính bạn, đừng chia sẻ cho người khác. Tóm tắt điều khoản Anthropic, OpenAI, Google (kể cả điểm rủi ro với Claude và Gemini): [POLICY.md](POLICY.md).
