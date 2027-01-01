# Hub thử nghiệm trên Tauri và aisw

Bấm **Hub** ở thanh bên. Mở phiên từ Hub dùng lệnh `aisw` đi kèm ứng dụng (Windows, macOS, `.deb`). Bản AppImage cần [cài `aisw`](../README.md#dòng-lệnh-aisw-cùng-lõi-cùng-kho-profile-với-ứng-dụng) cùng phiên bản. Bản Electron cũ không có Hub. Chưa kiểm chứng trên macOS, Linux hay tài khoản thật.

## Hạn mức

Mở **Hub** bằng biểu tượng bốn ô trên thanh bên. Nếu có tài khoản Codex, Hub ưu tiên hiển thị Codex. Chọn nhà cung cấp, tìm theo tên profile và sắp xếp theo thứ tự nên dùng, tên hoặc giờ reset gần nhất. Hai thanh trên mỗi hàng là phần **đã dùng** của 5 giờ và 7 ngày, giống danh sách chính. Thanh xám là số liệu cũ hơn 2 giờ. Mở **Lịch sử** để xem mức đã dùng cao nhất mỗi ngày. **Đọc lại dữ liệu** chỉ tải lại dữ liệu cục bộ.

Với Claude và Codex, bấm **Mở riêng** để chạy CLI bằng tài khoản đã chọn mà không đổi phiên chính. Biểu tượng thư mục cạnh nút này tạo cấu hình Workspace với tài khoản đã chọn sẵn. Bấm **Chọn thư mục** để điền đường dẫn và gợi ý tên workspace.

Mỗi lần lõi Rust ghi được số liệu mới, nó lưu đỉnh phần trăm theo từng cửa sổ 5 giờ và 7 ngày vào .daily.json của profile. Biểu đồ 7 hoặc 30 ngày tính theo UTC. Khoảng trống nghĩa là chưa đo. Không quy đổi phần trăm giữa các gói thành token. Tỷ lệ đã dùng là trung bình đơn giản của các cửa sổ còn hiệu lực, có mẫu trong 2 giờ.

**Đề xuất** là tài khoản nên dùng lúc này: đã ghim trước, rồi limit tuần sắp reset, rồi đã dùng ít nhất; bỏ qua tài khoản hết hạn mức hoặc cần đăng nhập lại. Auto Switch và gợi ý khi hết limit cũng theo thứ tự này. Chọn `@best` để mở tài khoản được đề xuất lúc đó; không còn tài khoản nào dùng được thì lệnh dừng. Phiên đã mở không tự đổi tài khoản.

## Workspace và OneX Standard

1. Thêm tài khoản ở màn hình chính. Trong menu ⋯ của tài khoản, chọn **Tạo workspace** để điền sẵn CLI và tài khoản. Có thể bắt đầu từ Hub. Trong Hub → Workspace, nhập ID, đường dẫn tuyệt đối tới repo tin cậy, chọn Claude hoặc Codex, tài khoản và model tuỳ chọn.
2. Với Claude, chọn OneX Standard để nạp trực tiếp ~/onex-claude-standard/plugins/onex-standard bằng --plugin-dir. Plugin đầy đủ gồm cả hook, agent và skill. Nếu plugin đã cài toàn máy, kiểm tra /plugin và /hooks trước khi nạp thêm để tránh trùng. Bản tích hợp không chạy dev-setup, không tự cài MCP của tổ chức và không cấp quyền board.
3. Khi chỉ cần tham khảo, bỏ chọn plugin đầy đủ rồi chọn hướng dẫn từng skill. Chế độ này chỉ chép SKILL.md, thiếu script, mẫu, hook và registry đi kèm. Với quy trình ticket thật nên dùng plugin đầy đủ. Quy tắc từng repo do OneX Standard quản lý. Kiểm tra đúng tên repo trong repos/ hoặc .claude/onex.json. onextools và onex-tools là hai repo khác nhau.
4. Thêm MCP HTTP cho phiên Claude bằng mỗi dòng tên=https://máy-chủ/đường-dẫn. Chỉ dùng URL tin cậy không chứa bí mật. Không hỗ trợ stdio, query, header hoặc mật khẩu. Danh sách này bổ sung vào cấu hình sẵn có. Để bỏ máy chủ, xoá dòng và lưu rồi mở phiên mới.
5. Muốn dùng API tương thích Anthropic, để trống tài khoản, điền URL HTTPS và tên biến dạng AISW_TEAM_KEY đã khai báo ngoài ứng dụng. Không đưa khoá vào URL, file hay giao diện. Mỗi workspace API dùng một CLAUDE_CONFIG_DIR riêng và không dùng profile OAuth. Chỉ dùng endpoint và repo tin cậy vì nội dung yêu cầu sẽ được gửi tới endpoint đó.
6. Lưu và bấm Mở. Chế độ profile dùng thư mục riêng giống aisw run. Với Codex, quy tắc repo vẫn dựa vào AGENTS.md. Claude plugin và MCP trong Hub chỉ dành cho Claude. Gemini chưa có chế độ song song.

CLI đọc cùng dữ liệu tại ~/.ai-switch/workspace.json. Tên ID bắt đầu bằng chữ ASCII hoặc số, sau đó cho phép thêm dấu chấm, gạch ngang và gạch dưới, tối đa 64 ký tự. Không lưu file cấu hình cá nhân trong repo.

```json
{"dir":"C:\\Users\\dev\\onex-tools","provider":"claude","profile":"@best","standard":true,"mcp":{}}
```

```sh
aisw edit workspaces tools workspace.json
aisw work tools
aisw dashboard
aisw edit workspaces tools null
```

## Chi phí và nhóm

Nhập tổng token đầu vào, đầu ra và đơn giá USD mỗi triệu token. Mỗi bộ ngày UTC, dự án, model chỉ có một dòng khi nhập từ Hub. Chia tổng tích số lượng và đơn giá cho một triệu. Đây là dự toán thủ công, chưa bao gồm giá cache, ưu đãi hoặc phí thuê bao. Có thể nhập tự động từ hệ thống nội bộ bằng `aisw edit costs <id> <file.json>` với các trường day (số ngày từ 1970-01-01 UTC), project, model, input, output, input_rate, output_rate. Dùng lại ID để thay dòng cũ.

Mục Nhóm chỉ nhận báo cáo do thành viên đồng ý chia sẻ thủ công. Bấm **Sao chép báo cáo** để đưa JSON tổng hợp vào clipboard rồi chuyển qua kênh đã duyệt. Khi nhập, đặt bí danh riêng cho từng người. Tổng gồm một ảnh chụp gần nhất được nhập cho mỗi bí danh, có thể khác ngày. Xem ngày từng dòng trước khi so sánh. Báo cáo chứa day, accounts, limited, input, output, usd. Không chia sẻ đầu ra đầy đủ của aisw dashboard vì có tên profile và đường dẫn. Không có máy chủ thu thập hay tự đồng bộ. Lệnh tương ứng là `aisw edit team <bí-danh> <file.json>`. Thay file bằng null để xoá. Dữ liệu cũ hơn 30 ngày bị ẩn và được dọn khi ghi tiếp.

## Phát hành có chữ ký trên Windows x64

Quản trị viên cần đặt biến AISW_UPDATE_ED25519 lúc biên dịch bằng khoá công khai Ed25519 dạng 64 ký tự hex. Giữ khoá riêng trong hệ thống phát hành. Chạy `node scripts/sign-update.js <file-setup.exe> <file-PEM-bên-ngoài-repo>` với cùng biến công khai rồi đính kèm file .exe.sig cạnh .exe trên GitHub Release. Chữ ký bao gồm tên repo, tên file chứa phiên bản và SHA-256 của file. Đây là chữ ký rời, không thay cho Authenticode.

Hub chỉ tải khi người dùng xác nhận. Dùng gh.exe tại C:\Program Files\GitHub CLI đã đăng nhập, chọn tag ai-switch-vX.Y.Z mới nhất trong 100 release gần nhất, kể cả pre-release. Kiểm tra chữ ký rồi mở trình cài và thoát. Quay lại sẽ tải lại phiên bản trước đã ghi lúc bắt đầu cập nhật, cũng yêu cầu chữ ký hợp lệ. Nếu huỷ trình cài, phiên bản đang chạy vẫn giữ nguyên. Không tự cập nhật CLI rời. Các bản tới 0.7.4 chưa có chữ ký rời nên không thể dùng làm đích rollback qua Hub. Bản build thiếu khoá sẽ từ chối cài đặt.
