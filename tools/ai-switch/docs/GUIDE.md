# AI Switch: hướng dẫn sử dụng

Dành cho người dùng cuối. Ứng dụng giúp bạn **lưu nhiều tài khoản Claude Code, Codex, Gemini CLI của chính bạn và chuyển qua lại không phải đăng nhập lại**, kiểm tra tài khoản nào cần đăng nhập lại, và mang giao diện Claude Code sang máy khác.

> Chỉ dùng cho **tài khoản của chính bạn, trên máy của bạn**. Không dùng để dùng chung tài khoản của người khác.

## Auto Switch cho Codex và Gemini

Mở tab nhà cung cấp, bấm **Auto Switch**, chọn ít nhất một tài khoản dự phòng. Chỉ chọn các tài khoản được phép chia sẻ ngữ cảnh dự án và lịch sử hội thoại. Khi chuyển, AI Switch đổi tài khoản mặc định trên máy. Ứng dụng chỉ dùng lại tài khoản đã hết hạn mức khi bật tùy chọn quay lại sau reset. Trong phiên CLI, mỗi tài khoản được thử tối đa một lần.

- **Codex → Bật theo dõi** kiểm tra hạn mức mỗi phút khi AI Switch chạy. Khi hết hạn mức, ứng dụng kiểm tra lại các tài khoản đã chọn, ưu tiên tài khoản còn nhiều hạn mức và báo kết quả. Đổi thủ công sẽ khiến bộ theo dõi dừng khi phát hiện thay đổi. Có thể chọn chuyển sớm khi một cửa sổ chỉ còn 5% và quay lại tài khoản ban đầu khi hết thời gian chờ, sau khi xác minh lại hạn mức. Theo dõi tạm dừng khi thoát hẳn. Tích **Tiếp tục theo dõi khi mở lại ứng dụng** để tự khôi phục nếu danh tính vẫn khớp. Codex Desktop đang mở có thể cần khởi động lại hoặc đăng nhập lại.
- Nút **Đối chiếu** hoặc lệnh `aisw desktop-status --json` kiểm tra email của tiến trình Codex qua proxy cục bộ. Nếu có biến CODEX_THREAD_ID, kết quả còn cho biết mã phiên đó có nằm trong 100 phiên đã nạp được trả về hay không. Email trùng chưa xác nhận đúng workspace hoặc tài khoản sẽ xử lý lượt tiếp theo. Nếu khác email, kiểm tra lại Desktop trước khi gửi nội dung.
- Tab Codex cập nhật các hồ sơ khoảng mỗi phút khi đang hiển thị. Thẻ tổng hợp lấy mẫu trong ba phút gần nhất. Mỗi tài khoản đóng góp tối đa 100 điểm cho mỗi cửa sổ, số điểm chỉ để so sánh tương đối giữa các gói. Dự báo cần đủ lịch sử sử dụng. Khi cho phép thông báo, ứng dụng cảnh báo tài khoản đang dùng khi đã dùng 90% hoặc có dự báo sắp chạm trần. Dùng `aisw auto-preview -p codex chinh phu` để thử chọn dự phòng mà vẫn giữ đăng nhập.
- **Gemini → Bật theo dõi** đang thử nghiệm với Gemini CLI 0.74.1 cài bằng npm trong tài khoản Windows. Ứng dụng gọi thư viện Gemini CLI để đọc hạn mức tài khoản Google hiện tại. Chỉ chuyển khi mọi nhóm model được trả về đều có dữ liệu hợp lệ và đã cạn. Hạn mức dự phòng Gemini chưa được xác minh trước khi đổi. Tắt theo dõi nếu bạn dùng API key hoặc thư mục Gemini tùy chỉnh.
- Hộp thoại Auto Switch hiển thị tối đa 50 lần tự chuyển gần nhất cho mỗi nhà cung cấp, gồm tên hồ sơ, thời gian và lý do. Dữ liệu lưu cục bộ trong `~/.ai-switch`. Khi chọn ghi nhớ, cấu hình lưu tên và định danh nhóm đã chọn trong thư mục dữ liệu ứng dụng.
- **Phiên CLI có nối hội thoại** hỗ trợ Codex và Gemini. Tắt theo dõi của nhà cung cấp đó trước khi mở phiên CLI. Chọn thư mục dự án, điền UUID phiên cục bộ nếu muốn tiếp tục, rồi bấm **Mở phiên CLI**. Để trống UUID để bắt đầu mới. Nhập một lượt mỗi dòng, dùng `/exit` để thoát. Ví dụ với hai tên hồ sơ đã lưu là `chinh` và `phu`, chạy `aisw auto -p codex chinh phu` hoặc `aisw auto -p gemini chinh phu` trong thư mục dự án. Thêm `-- UUID` ở cuối để nối phiên.
- Gemini chuyển khi CLI trả về lỗi hạn mức nhận diện được. Lỗi 429 chung không đủ để chuyển. CLI giữ mã phiên cho lượt kế tiếp nếu nhà cung cấp hỗ trợ nối phiên đó. Hãy kiểm tra kết quả trước khi nhập tiếp vì lượt lỗi có thể đã thực hiện một phần công việc. AI Switch không tự gửi lại lượt lỗi. Nếu thiếu mã phiên hoặc không còn tài khoản dự phòng hợp lệ, phiên sẽ dừng.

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
- **Trong danh sách:** mỗi tài khoản có thanh % đã dùng và giờ reset. Bấm **Kiểm tra** (hoặc **Kiểm tra tất cả**) để lấy số mới của Claude, tốn một prompt "hi" rất ngắn mỗi tài khoản. Trên Tauri, khi mở danh sách Codex, ứng dụng hỏi Codex App Server cho tài khoản thiếu dữ liệu hoặc mẫu cũ từ 15 phút, tối đa một lần mỗi 15 phút cho mỗi profile trong phiên ứng dụng. Dùng **Cập nhật hạn mức** cho tất cả hoặc menu ⋯ của từng tài khoản. Không gửi prompt hay đổi tài khoản chính. Nếu truy vấn lỗi, app giữ số cũ và hiển thị cảnh báo.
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
