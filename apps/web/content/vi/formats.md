# 19 định dạng tệp

Tessera đọc các tệp ứng dụng của bạn đang có và ghi lại đúng cách nền tảng của chúng cần, tối đa 5 MB mỗi tệp.

| Dành cho | Định dạng |
|---|---|
| Web | JSON phẳng, JSON lồng nhau, i18next JSON, YAML, YAML phẳng, Rails YAML |
| Ứng dụng | Flutter ARB, `strings.xml` của Android và Compose, `.strings` và `.stringsdict` của iOS, Xcode String Catalog, tệp XLIFF xuất từ Xcode |
| Máy chủ và máy tính | .NET `.resx`, Java `.properties`, gettext PO |
| Người dịch và mọi người khác | XLIFF 1.2, CSV, bảng tính Excel |

## Số nhiều thành một văn bản

Các dạng số nhiều của một định dạng, như `<plurals>` trong Android, là một văn bản có nhiều dạng trong Tessera, và quay về đúng cách định dạng đó viết. Mỗi ngôn ngữ có đúng những dạng nó cần.

```text
{count, plural, other {# tệp}}
```

## Giữ nguyên chú thích và thứ tự

`tessera pull` sửa ngay trong tệp ở kho mã của bạn. Chú thích, thứ tự khóa và cách thụt dòng được giữ, nên pull request chỉ cho thấy phần đã dịch.

## Không mất gì trong im lặng

Văn bản mà một định dạng không chứa được sẽ được nêu tên kèm lý do trước khi nhập hoặc xuất. Tệp hỏng bị từ chối kèm dòng và cột có lỗi.

## Chuyển giữa các định dạng

Một dự án xuất được mọi định dạng ở trên, nên tệp Android có thể thành tệp `.strings` cho iOS. Các [lệnh](/docs/cli) nhận nhiều tệp của một ứng dụng cùng lúc.
