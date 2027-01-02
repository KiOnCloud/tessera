# Ứng dụng của bạn, bằng mọi ngôn ngữ người dùng nói

Lập trình viên đẩy văn bản của ứng dụng lên, người dịch làm việc ngay trên trình duyệt, AI dịch nháp phần còn thiếu, và bản dịch đã duyệt quay về kho mã.

## Đẩy lên từ kho mã

Một lệnh gửi tệp nguồn. Tessera cho thấy văn bản nào mới, văn bản nào đã đổi và bản dịch nào vì thế mà cũ. Thay đổi trên nhiều chuỗi có thể hoàn tác, và khóa đã xóa còn nằm trong thùng rác 30 ngày.

```sh
npx tessera login
npx tessera init
npx tessera push
```

## Dịch trên một bảng

Mỗi khóa là một hàng, mỗi ngôn ngữ là một ô. Trình soạn thảo hiện ngữ cảnh, ảnh chụp màn hình, thuật ngữ và những gì đã duyệt cho văn bản tương tự. Các kiểm tra chạy trong lúc bạn gõ, nên bản dịch làm mất placeholder sẽ không duyệt được.

## Để AI viết bản nháp đầu tiên

Claude dịch nháp những văn bản còn thiếu, có sẵn bảng thuật ngữ và các bản dịch trước của bạn. Bản nháp vẫn là bản nháp: con người duyệt những gì người dùng đọc.

## Mang về ứng dụng

`tessera pull` ghi các văn bản đã duyệt vào tệp của ứng dụng, giữ nguyên chú thích và thứ tự. Pipeline có thể làm việc này mỗi đêm và mở pull request. Hoặc xuất bản văn bản tại một địa chỉ và sửa chúng mà không cần phát hành lại.

## Hợp với những gì bạn đang dùng

Tessera đọc và ghi [19 định dạng tệp](/vi/formats), từ JSON đến Android, iOS, Flutter, .NET và gettext. [HTTP API](/docs/api), webhook và [địa chỉ MCP cho AI agent](/docs/mcp) kết nối phần còn lại.

## Tự vận hành

Tessera chạy trên Cloudflare Workers hoặc trong một container Docker với một tệp SQLite. Mã nguồn công khai, giấy phép cho phép dùng phi thương mại. Trang [tự vận hành](/docs/self-hosting) có đủ các bước.
