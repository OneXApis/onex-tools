# Điều khoản của nhà cung cấp và cách AI Switch ứng xử

Đã đọc nguyên văn các trang dưới đây ngày 30/12/2026. Đây là **tóm tắt kỹ thuật, không phải tư vấn pháp lý**; điều khoản có thể đổi, người có thẩm quyền của công ty cần rà lại trước khi phát hành rộng.

| Nhà cung cấp | Nguồn đã đọc | Điều đáng chú ý | Tác động tới AI Switch |
|---|---|---|---|
| **Anthropic** (Claude Code) | [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance), mục "Authentication and credential use" | Đăng nhập OAuth dành cho người mua gói Free/Pro/Max/Team/Enterprise. Nhà phát triển không được thu thập, lưu hoặc làm trung gian cho thông tin đăng nhập hay token phiên Claude.ai. Anthropic có quyền áp biện pháp mà không báo trước. Không thấy câu cấm dùng nhiều tài khoản của chính mình | **Chế độ thư mục riêng** (mặc định trên macOS) không đọc hay chép token: chính `claude` đăng nhập và lưu. **Chế độ chép file** (mặc định trên Windows) có chép file đăng nhập vào kho profile, tức là *lưu* thông tin đăng nhập; đây là điểm rủi ro cao nhất, xem "Quyết định cần người có thẩm quyền" |
| **Google** (Gemini CLI) | [tos-privacy.md](https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md) | Truy cập trực tiếp dịch vụ phía sau Gemini CLI bằng phần mềm bên thứ ba (ví dụ dùng OAuth của Gemini CLI trong công cụ khác) là vi phạm và có thể bị đình chỉ hoặc chấm dứt tài khoản. Không nói về nhiều tài khoản | AI Switch **không gọi API của Google**; chỉ chép file đăng nhập qua lại và để chính `gemini` chạy. Đây vẫn là vùng xám vì có chép file OAuth. Gemini CLI không có biến thư mục cấu hình nên chưa có chế độ thư mục riêng |
| **OpenAI** (Codex) | [Terms of Use](https://openai.com/policies/terms-of-use/), [Codex auth](https://developers.openai.com/codex/auth) | Không được chia sẻ thông tin đăng nhập tài khoản hay cho người khác dùng tài khoản của mình; có thể bị đình chỉ nếu vi phạm điều khoản. Tài liệu Codex dặn coi `auth.json` như mật khẩu, và mô tả chép `auth.json` sang máy không giao diện như một cách đăng nhập dự phòng. Không thấy câu cấm dùng nhiều tài khoản của chính mình | Dùng cho tài khoản của chính bạn thì phù hợp. Tuyệt đối không đưa `auth.json` hay thư mục profile cho người khác. Codex hỗ trợ `CODEX_HOME` riêng nên có thể làm chế độ thư mục riêng sau này |

## Cách dùng đúng
- Chỉ dùng cho **tài khoản của chính bạn, trên máy của bạn**. Không chia sẻ thư mục profile, file xuất hay token cho ai.
- AI Switch **không gọi API của nhà cung cấp**. Đăng nhập, kiểm tra thật ("hi"), đọc hạn mức Codex (qua `codex app-server`) và mở công cụ đều do chính CLI chính thức làm.
- **Không thêm theo dõi hạn mức Gemini nền.** Gemini CLI không có lệnh trả hạn mức, nên muốn đọc phải dùng OAuth của nó để gọi thẳng dịch vụ của Google, đúng điều Google cấm. Bản thử 0.8.0 từng làm vậy và đã bỏ trước khi phát hành. Chỉ đổi tài khoản khi chính `gemini` báo hết hạn mức trong phiên `aisw auto`.
- Auto Switch dùng chung nội dung hội thoại giữa các tài khoản được chọn. Khác workspace thì người dùng phải xác nhận được phép.
- Mỗi tài khoản phải do chính người dùng đăng nhập bằng gói hợp lệ của họ; công cụ không tạo, mua, thuê hay chia sẻ tài khoản.

## Quyết định đã chốt (30/12/2026, chủ dự án)
Ưu tiên **tiện cho người dùng**, giữ nguyên hành vi hiện tại:
1. **Claude:** Windows/Linux giữ chế độ chép file (bấm là chuyển ngay); macOS giữ chế độ thư mục riêng. Ai muốn nghiêm hơn về điều khoản đặt `AI_SWITCH_MANAGED=1`.
2. **Gemini:** giữ chép file, vẫn bật. Quản trị viên công ty muốn tắt thì dùng `policy.json` (`disableProviders: ["gemini"]`).
3. **Codex:** giữ như hiện tại, chưa làm chế độ thư mục riêng.

Rủi ro còn lại (Anthropic không cho bên thứ ba lưu thông tin đăng nhập; Google cấm dùng OAuth của Gemini CLI trong phần mềm bên thứ ba) do chủ dự án chấp nhận khi chọn hướng này. Nếu có nhà cung cấp cảnh báo hay đình chỉ tài khoản, quay lại mục này và đổi mặc định.

## Hạn đăng nhập từng nhà cung cấp (AI Switch đọc được gì)
- **Claude:** hạn thật (`loginExpiresAt`), báo trước khi hết.
- **Codex:** đọc `exp` trong `id_token`; OpenAI không công bố hạn phiên tối đa theo ngày, CLI tự làm mới. Chỉ biết chắc khi kiểm tra thật hoặc khi CLI báo lỗi.
- **Gemini:** đọc `expiry_date` của access token (ngắn hạn, được làm mới bằng refresh token). Tài khoản lưu quá 30 ngày chưa đồng bộ được gắn nhãn "nên kiểm tra".
