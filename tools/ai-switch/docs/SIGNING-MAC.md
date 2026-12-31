# Ký và notarize bản macOS

Ký xong thì người dùng mở app bình thường, không bị Gatekeeper chặn. Người làm: **Account Holder** của tài khoản Apple Developer. Không gửi khoá, file `.p12`, `.p8` hay mật khẩu qua chat, email hoặc git.

## 1. Tạo chứng chỉ (một lần, dùng nhiều năm)
Trên máy Mac: mở **Keychain Access → Certificate Assistant → Request a Certificate From a Certificate Authority**, chọn **Saved to disk**. Trên Windows dùng Git Bash, trong một thư mục riêng ngoài mọi repo:
```
openssl genrsa -aes256 -out key.pem 2048
MSYS_NO_PATHCONV=1 openssl req -new -key key.pem -out request.csr -subj "/CN=AI Switch signing/C=VN"
```
Vào [Certificates → +](https://developer.apple.com/account/resources/certificates/add), chọn **Developer ID Application** (không phải Apple Distribution), chọn **G2 Sub-CA**, tải `request.csr` lên rồi tải `developerID_application.cer` về. Mỗi tài khoản chỉ có tối đa 5 chứng chỉ loại này. Đừng thu hồi khi không cần: các bản đã ký có thể không mở được nữa.

## 2. Đóng thành .p12
Trên Mac: bấm đúp file `.cer`, rồi trong Keychain Access xuất chứng chỉ cùng khoá riêng ra `.p12`. Trên Windows:
```
openssl x509 -inform der -in developerID_application.cer -out cert.pem
openssl pkcs12 -export -legacy -inkey key.pem -in cert.pem -out signing.p12
base64 -w0 signing.p12 > signing.p12.b64
```

## 3. Ký trên máy bất kỳ, kể cả Windows (cách đã dùng cho 0.7.2)
Khoá không rời khỏi máy. Cần một lần:
```
cargo install apple-codesign --version 0.29.0 --locked
rcodesign encode-app-store-connect-api-key -o ~/.signing/notary.json <Issuer ID> <Key ID> AuthKey_<Key ID>.p8
```
Mỗi bản phát hành: dựng trên máy Mac hoặc CI bằng `npm run tauri:build` (sinh sẵn `app-de-ky.tar.gz`), rồi:
```
python scripts/sign-mac.py app-de-ky.tar.gz AI-Switch-<phiên bản>-universal.zip --cli aisw-<phiên bản>-macos-universal <file aisw đã ký>
```
Trước khi phát hành phải kiểm tra trên máy Mac: `spctl --assess --type execute --verbose=4 "AI Switch.app"` phải ra `accepted` và `source=Notarized Developer ID`.

## 4. Cách khác: ký trên Codemagic (chưa từng chạy)
Trong app `onex-tools`, tab **Environment variables**, thêm hai biến vào nhóm `apple_signing`, đánh dấu **Secret**:

| Biến | Giá trị |
|---|---|
| `APPLE_CERTIFICATE` | nội dung `signing.p12.b64` |
| `APPLE_CERTIFICATE_PASSWORD` | mật khẩu đặt khi xuất `.p12` |

Khoá notarize dùng lại nhóm `app_store_connect` của app mobile (`APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_IDENTIFIER`, `APP_STORE_CONNECT_PRIVATE_KEY`). Nếu nhóm đó chỉ khai báo riêng cho app mobile thì khai báo lại cho `onex-tools`. Tên chứng chỉ được đọc từ file ký, không cần khai báo.

Chạy workflow **AI Switch (Tauri) - macOS đã ký và notarize**. Build chỉ xanh khi `codesign`, `stapler` và `spctl` đều đạt.

## Khi chưa có chứng chỉ
App được ký tạm (ad-hoc, `signingIdentity: "-"`). macOS vẫn chặn lần đầu. Nếu báo app bị hỏng hoặc không thấy **Open Anyway**, chạy trong Terminal sau khi kéo app vào Applications:
```
xattr -dr com.apple.quarantine "/Applications/AI Switch.app"
```
Chỉ làm vậy với file tải từ trang Releases của repo này và đã so đúng SHA256.
