# Tra cứu hồ sơ CME

Trang cho học viên và giảng viên xem các khóa đã tham gia, số giấy, ngày cấp, giờ quy đổi và tình trạng cấp. Nhập **họ tên và ngày sinh** để tìm các dòng khớp trên cả sáu nhóm hồ sơ. Nếu ngày sinh không dùng được, có thể tra bằng họ tên, nhóm hồ sơ và số giấy chứng nhận hoặc chứng chỉ. Sau khi duyệt, trang mở ở mục **Tất cả** với mọi hồ sơ đã xác minh, xếp mới nhất trước. Tìm theo tên khóa không cần dấu hoặc số giấy. Nút **Mới → cũ** đảo thứ tự. Có thể lọc đồng thời theo trạng thái, tháng và nhóm, rồi chọn **Xóa bộ lọc** để xem lại toàn bộ. Các thao tác này chỉ áp dụng trên những dòng đã trả về cho phiên hiện tại.

## Triển khai qua trình duyệt với GitHub Pages và Google Apps Script

**Không cần chạy chương trình trên máy cá nhân.** GitHub Actions đóng gói mã nguồn. GitHub Pages hiển thị biểu mẫu Google Apps Script ngay trên trang. Người tra cứu đăng nhập Google và không cần quyền vào bảng. Khi tắt mã dùng một lần, bất kỳ tài khoản Google nào biết đúng họ tên và ngày sinh cũng có thể tra cứu. Hai thông tin này không xác minh được chủ hồ sơ. Hệ thống dùng [hạn mức Apps Script của tài khoản](https://developers.google.com/apps-script/guides/services/quotas). Khi hết hạn mức hoặc khi dịch vụ gián đoạn, tra cứu có thể tạm dừng.

Biểu mẫu nhập tên và ngày sinh hiện ngay trên GitHub Pages trong lúc trình duyệt tải Apps Script ở nền. Khi bấm **Tra cứu**, nếu Google chưa sẵn sàng, trang giữ yêu cầu trong bộ nhớ tạm của tab. Sau khi hai bên xác nhận kết nối, trang chuyển hai trường một lần qua [MessageChannel](https://developer.mozilla.org/en-US/docs/Web/API/Channel_Messaging_API/Using_channel_messaging) và xóa biểu mẫu ban đầu khi khung xác nhận đã nhận. Tên và ngày sinh không nằm trong URL, không gửi về máy chủ GitHub và không lưu trong bộ nhớ lâu dài. Mã dùng một lần và kết quả chỉ hiển thị trong khung Google. Nếu hết thời gian chờ, trang hủy yêu cầu đang đợi và giữ nội dung để người dùng thử lại.

Chỉ chế độ nhúng có tham số `portal` hợp lệ mới dùng [ALLOWALL](https://developers.google.com/apps-script/reference/html/x-frame-options-mode). Khi đó Google cho phép các trang khác tải khung. Khung kiểm tra trang trên cùng tại `https://phongdaotaobvtn.github.io` và mã ngẫu nhiên của lần tải. Trang cha kiểm tra nguồn gửi, miền Google và mã lần tải trước khi mở kênh. Các dự án trên cùng tên miền GitHub Pages có chung quyền nguồn gốc nên chỉ cấp quyền sửa cho quản trị viên tin cậy. Nếu thay tên miền, cập nhật `connectPortal` trong `frontend/app.js` và triển khai lại Apps Script. Mở riêng `/exec` vẫn dùng bảo vệ mặc định và có thể hiện thông báo của Google.

### Cài đặt một lần

1. Dùng tài khoản Google được đơn vị cho phép, tốt nhất chỉ quản lý dữ liệu CME. Tạo **thư mục riêng trong Drive của tôi** với quyền chung **Bị hạn chế**. Tạo bản sao Excel tại đó rồi mở bản sao và chọn **Tệp → Lưu dưới dạng Google Trang tính**. Xác nhận lại quyền chung của bản Trang tính và kiểm tra từng người có quyền. Chỉ người quản trị tin cậy được sửa bảng vì họ cũng sửa được [mã Apps Script gắn với bảng](https://developers.google.com/apps-script/guides/bound). Không gắn mã vào bản chia sẻ qua liên kết.
2. Đối chiếu dữ liệu với sổ cấp tin cậy, nhất là ngày tháng sau khi chuyển từ Excel, các dòng điều chỉnh, công thức và trường văn bản. Giữ nguyên tên 6 trang, tiêu đề, vị trí các cột. Bản này **không tự đồng bộ** nếu Excel cũ thay đổi. Có thể dùng bản Google Trang tính riêng làm nguồn chính sau khi đối chiếu. Nếu cập nhật hàng loạt, thu hồi mã trước, rồi kiểm tra lại.
3. Mở [mã cài đặt CME.gs.txt](https://phongdaotaobvtn.github.io/phongdaotao/CME.gs.txt), chọn toàn bộ và sao chép. Trong bản Google Trang tính riêng, chọn **Tiện ích mở rộng → Apps Script**. Với dự án mới, thay hàm mẫu trong `Code.gs` bằng toàn bộ nội dung vừa sao chép rồi lưu. Không dán mã vào ô của bảng. Không cần nhập liên kết Drive. Gói này chứa mã và logo, không chứa danh sách.
4. Tải lại Google Trang tính. Chọn một ô trên dòng hồ sơ thử đã kiểm tra rồi mở **CME → Tìm hồ sơ và cấp mã từ dòng đang chọn**. Kiểm tra quyền truy cập Google yêu cầu, cấp quyền bằng tài khoản quản trị của đơn vị. Nếu chính sách của đơn vị chặn ứng dụng, liên hệ quản trị viên Google Workspace. Không cấp quyền cho khách tra cứu vào bảng.
5. Trong Apps Script, chọn **Triển khai → Tùy chọn triển khai mới → Ứng dụng web**. Chọn chạy với tư cách **Tôi**. Giới hạn người truy cập trong tổ chức nếu phù hợp. Nếu có học viên ngoài đơn vị, chọn phạm vi nhỏ nhất cho phép họ đăng nhập Google theo chính sách của bệnh viện. Xem [hướng dẫn triển khai của Google](https://developers.google.com/apps-script/guides/web). Sao chép URL ứng dụng kết thúc bằng `/exec`. Đây là địa chỉ công khai của ứng dụng, khác liên kết bảng.
6. Thử trực tiếp URL `/exec` bằng tài khoản học viên với hồ sơ mẫu. Kiểm tra sai ngày sinh, trùng tên, dùng lại mã, thu hồi mã, sửa dòng đã duyệt và bấm từng thẻ để đọc chi tiết. Không bật cho người dùng thật khi chưa kiểm tra.
7. Bản phát hành dùng địa chỉ ứng dụng công khai trong [deploy/webapp.txt](deploy/webapp.txt). Để đổi đích mà không sửa mã, mở **Settings → Secrets and variables → Actions → Variables → New repository variable**. Đặt `CME_WEBAPP_URL` bằng URL `/exec`. Để trống `CME_ORIGIN`. Vào **Actions → GitHub Pages → Run workflow → main**. Kiểm tra biểu mẫu ngay trên [GitHub Pages](https://phongdaotaobvtn.github.io/phongdaotao/). Nếu cần, chọn **Đăng nhập Google**, quay lại trang rồi chọn **Thử lại**. Trình duyệt chặn cookie của Google trong khung có thể khiến biểu mẫu không tải được. Không đưa ID bảng, tệp Excel, khóa truy cập hay mã cá nhân vào GitHub.

Khi cập nhật mã, sao chép lại gói mới, lưu và chọn **Triển khai → Quản lý các tùy chọn triển khai → Chỉnh sửa → Phiên bản mới** để giữ URL. Tắt bản triển khai cũ không sử dụng. Xóa biến trên GitHub sẽ dùng lại địa chỉ mặc định khi xuất bản lần sau. Muốn dừng dịch vụ, hãy tắt bản triển khai bên Google.

### Tối ưu tốc độ và kiểm tra tại chỗ

Khi tra cứu không cần mã, lần đầu hệ thống đọc cột họ tên của sáu trang và lưu tạm các nhóm vị trí dòng trong [bộ nhớ đệm Apps Script](https://developers.google.com/apps-script/reference/cache/cache) tối đa 3 phút. Các nhóm chỉ chứa mã trang và số dòng. Hệ thống dùng [thời điểm cập nhật tệp](https://developers.google.com/apps-script/reference/drive/file#getLastUpdated()) để nhận biết phiên bản bảng. Khi phiên bản thay đổi hoặc bộ nhớ đệm bị xóa, lượt tra cứu sau sẽ quét lại. Nếu Google báo cập nhật chậm, dòng mới có thể chưa xuất hiện ngay.

Các lượt tra cứu vẫn kiểm tra quyền riêng tư của tệp, giới hạn tần suất, đọc lại tiêu đề và dữ liệu gốc của các dòng ứng viên, rồi đối chiếu họ tên và ngày sinh. Hai tên khác nhau có thể thuộc cùng nhóm vị trí. Vị trí dòng không quyết định quyền xem. Khi thử với 5.303 dòng giả và 6 dòng cùng tên, lượt tra đã có chỉ mục đọc 824 lượt ô bằng SpreadsheetApp hoặc 412 lượt ô bằng Sheets API.

Giữ nguyên cách cài thông thường để chạy với `SpreadsheetApp`. Nếu có thể bật [dịch vụ Google Sheets nâng cao](https://developers.google.com/apps-script/advanced/sheets), mở **Apps Script → Dịch vụ → + → Google Sheets API**, chọn **v4**, giữ mã nhận dạng **Sheets** rồi bấm **Thêm**. Nếu dự án dùng Google Cloud riêng, hãy bật Google Sheets API trong dự án đó. Cấp quyền bằng tài khoản quản trị khi Google yêu cầu. Không cần API key trong GitHub.

1. Chọn một ô trên dòng đã đối chiếu có ngày sinh đầy đủ. Mở **CME → Kiểm tra cấu hình và tốc độ đọc**. Báo cáo hiển thị chế độ đọc, kết quả kiểm tra tiêu đề, số dòng ứng viên và thời gian tính bằng mili giây. Thao tác này không cấp mã. Đo trên cùng một dòng vài lần để so sánh hai chế độ.
2. Khi bật dịch vụ nâng cao, báo cáo phải hiện **Sheets API · batchGet**. Nếu dịch vụ đã bật nhưng thiếu quyền hoặc hết hạn mức, hệ thống dừng thao tác. Để quay lại chế độ mặc định, gỡ dịch vụ Sheets trong Apps Script, kiểm tra lại rồi cập nhật bản triển khai.
3. Sau khi cập nhật mã hoặc dịch vụ, triển khai **Phiên bản mới** trên URL cũ. Kiểm tra lại bằng hồ sơ mẫu trước khi cấp mã thật. Nếu đổi cách lưu ngày hoặc sửa bảng, thu hồi các mã đang chờ và cấp lại sau khi đối chiếu.

Mỗi lượt cấp mã đọc cột tên theo từng khối tối đa 5.000 dòng. Hệ thống đọc chi tiết ở các dòng trùng tên, kiểm tra lại họ tên và ngày sinh, rồi mới đưa vào danh sách để cán bộ duyệt. Khi tra bằng mã, chỉ đọc tiêu đề và các dòng được duyệt. Các dòng liền nhau được đọc chung. Chế độ nâng cao gom tối đa 12 vùng trong một [yêu cầu batchGet](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet). Giới hạn 50.000 dòng dữ liệu trên mỗi trang. Nếu vượt giới hạn, việc dò theo ngày sinh sẽ dừng để tránh duyệt thiếu hồ sơ.

Khi thử bằng 5.303 dòng giả trên 6 trang, trong đó có 6 dòng cùng tên, bước tìm ứng viên đọc 6.271 lượt ô theo chế độ mặc định và 5.787 lượt ô với Sheets API. Cách đọc cũ tương ứng 379.046 lượt ô, tính cả lần đọc công thức. Đây là số liệu mô phỏng về lượng dữ liệu, thời gian thực phụ thuộc bảng và dịch vụ Google.

Trình duyệt nhận toàn bộ hồ sơ đã duyệt trong một lượt. Danh sách dựng 8 thẻ đầu, nút **Xem thêm** dựng tối đa 8 thẻ tiếp theo. Tìm kiếm và bộ lọc áp dụng cho cả những thẻ chưa hiện. Mở chi tiết không gửi thêm yêu cầu. Không lưu hồ sơ trong bộ nhớ đệm dùng chung hay bộ nhớ lâu dài của trình duyệt.

### Chọn chế độ tra cứu trong menu CME

Kết quả hiển thị ngày theo **DD/MM/YYYY**. Với hồ sơ Hội nghị có ngày và tháng bị đảo giữa cột J và bộ K–M, nếu cả hai cách đọc đều hợp lệ, hệ thống tạm bỏ dòng đó. Sau khi đối chiếu và xác minh bộ K–M đúng, chọn dòng rồi dùng **CME → Đối chiếu ngày sinh Hội nghị theo K–M**. Xác nhận chỉ có hiệu lực cho đúng dòng, tên, số giấy và các ô ngày sinh đã kiểm tra. Thực hiện lại để gỡ xác nhận. Thao tác này không sửa bảng nguồn và không áp dụng cho các dòng khác.

Mỗi bản cài mới mặc định yêu cầu mã. Chỉ quản trị viên có quyền sửa bảng mới được sử dụng menu **CME**. Thay đổi chế độ áp dụng cho cả ứng dụng. Tải lại trang tra cứu sau khi đổi chế độ.

- **Tra cứu bằng họ tên và ngày sinh, không cần mã** cho phép mọi tài khoản Google được dùng ứng dụng tra cứu bằng họ tên đầy đủ và ngày sinh. Hệ thống bỏ khoảng trắng thừa và không phân biệt hoa thường. Khi nhập hoàn toàn không dấu, kể cả dùng D thay cho Đ, hệ thống chỉ trả hồ sơ nếu các dòng khớp ngày sinh có cùng một cách viết tên sau khi chuẩn hóa khoảng trắng và chữ hoa thường. Nếu có nhiều cách viết, hãy nhập tên đúng dấu theo hồ sơ. Khi nhập có dấu, hệ thống đối chiếu chính xác dấu. Chế độ này duy trì đến khi quản trị viên tắt. Không hỗ trợ tìm bằng số giấy khi đang tắt mã. Không tự ghép ngày sinh thiếu hoặc mâu thuẫn. Hệ thống giới hạn tần suất bằng bộ nhớ đệm tạm thời, tối đa 5 lượt trong một phút và 30 lượt trong một giờ khi dữ liệu giới hạn còn trong bộ nhớ đệm.
- **Yêu cầu lại mã dùng một lần** khôi phục quy trình duyệt bên dưới. Lệnh này chặn truy vấn trực tiếp tiếp theo ở máy chủ. Những kết quả đã hiển thị vẫn có thể được xem cho đến khi đóng hoặc hết phiên.

**Lưu ý về quyền riêng tư.** Ở chế độ không cần mã, hệ thống không kiểm tra liên hệ giữa tài khoản đăng nhập và chủ hồ sơ. Bất kỳ người nào có quyền mở ứng dụng và biết đúng hai thông tin đều có thể xem các dòng khớp. Nếu có nhiều người cùng tên và ngày sinh, hồ sơ có thể xuất hiện chung. Để chỉ cấp quyền xem sau khi xác minh đúng người, sử dụng chế độ có mã.

### Cấp quyền xem khi yêu cầu mã

- Cán bộ xác minh người nhận bằng hồ sơ đăng ký tin cậy. Chọn một dòng của người đó rồi dùng menu **CME**. Hệ thống tìm tên đầy đủ có dấu và ngày sinh trên cả sáu trang. Danh sách đối chiếu chỉ hiện trong bảng của cán bộ. Không xem họ tên và ngày sinh là bằng chứng danh tính.
- Đọc từng dòng, kiểm tra đơn vị, khóa và số giấy. Nhập các mã dòng được phép xem, ví dụ `3-123 4-456`. Chỉ nhập **TẤT CẢ** khi chắc chắn mọi dòng đúng người. Nếu ngày sinh thiếu hoặc mâu thuẫn, chỉ cấp riêng dòng đang chọn, dùng cách tra theo nhóm và số giấy.
- Trao riêng mã dùng một lần cho đúng người. Mã có hiệu lực tối đa 30 phút. Người tra cứu nhập họ tên, ngày sinh hoặc nhóm và số giấy, rồi dán mã. Kết quả tự đóng sau 5 phút. Dùng **CME → Thu hồi tất cả mã đang chờ** để vô hiệu các mã chưa dùng. Không thể thu hồi ảnh chụp hoặc dữ liệu đã xem.
- Mã đã dùng, sai, hết hạn, dòng thay đổi nội dung hiển thị, bảng chia sẻ qua liên kết hay tra cứu sai đều không trả dữ liệu. Apps Script lưu dấu đối chiếu, ID bảng, mã dòng và hạn dùng trong thuộc tính của dự án. Mã hết hạn được dọn ở lần cấp sau. Không lưu mã nguyên văn vào bảng. Mỗi lần cấp tối đa 60 dòng.
- Chọn một thẻ để xem họ tên, ngày sinh đã đối chiếu, đơn vị, tên khóa, phụ trách chương trình, thời gian, số tiết bằng số và chữ nếu có, số giấy và trạng thái cấp. Kết quả không thay thế giấy chứng nhận. Người có mã và thông tin tương ứng có thể sử dụng mã trước chủ hồ sơ, vì vậy cần giữ kín mã và xác minh người nhận.

---

## Phần dành cho nhà phát triển và phương án máy chủ Python tùy chọn

Các bước dưới đây độc lập với phương án Apps Script ở trên.

### Xem bản thử

Dùng Python 3.10 trở lên tại thư mục dự án.

```powershell
python scripts/build_pages.py
python -m unittest discover -s tests -v
```

Khi chưa đặt `CME_ORIGIN`, mở [trang dùng thử](.local/pages/index.html) bằng trình duyệt. Chọn ngày sinh mẫu **03/04/1990** rồi **Tra cứu**. Kết quả gồm 3 hồ sơ với 57,5 giờ. Thử lọc **Đang xử lý** rồi chọn **Tháng 07/2026** hoặc tìm từ khóa `cap cuu`. Bấm **Tra cứu lại** và chọn **18/09/1992**. Người mẫu thứ hai trùng họ tên nhưng chỉ có một chứng chỉ 24 giờ. Thử cùng hai nút ngày sinh sau khi chuyển sang **Tra bằng số GCN hoặc chứng chỉ**. Trình duyệt chặn kết nối tới API trong bản tĩnh.

Để thử cả phần nhận yêu cầu với dữ liệu giả, chạy `python -m server.service demo` rồi mở [trang thử trên máy](http://127.0.0.1:8000/). Máy chủ thật không tự duyệt thông tin mẫu. Dùng Ctrl+C để dừng.

## Bảo vệ nguồn trước khi dùng dữ liệu thật

1. Trên Google Drive, chọn **Chia sẻ → Quyền truy cập chung → Bị hạn chế**. Rà soát người có quyền, nhóm, thư mục cha và bản sao đã chia sẻ. Nếu tệp từng cho phép chỉnh sửa công khai, đối chiếu lịch sử phiên bản và sổ cấp phát tin cậy trước khi nhập.
2. Lưu bản Excel đã đối chiếu ngoài mọi kho Git và thư mục phục vụ web. Giới hạn quyền đọc thư mục riêng cho người phụ trách và tài khoản dịch vụ cần thiết. Không đưa Excel, tệp trung gian, cơ sở dữ liệu hoặc dữ liệu cá nhân vào GitHub, Actions, tệp ghi lỗi hay dịch vụ phân tích.
3. Chỉ dùng bản đã duyệt để phát hành. Kiểm tra thủ công tiêu đề khóa học, đặc biệt các dòng dán lệch cột, điều chỉnh, thiếu dữ liệu và trường văn bản tự do. Bộ lọc không thể nhận diện mọi tên riêng trong văn bản.

## Đọc bảng và kiểm tra trùng

Ví dụ bên dưới dùng thư mục riêng có sẵn và được phân quyền trên máy quản trị. Thay đường dẫn bằng vị trí thực tế.

```powershell
$book = 'D:\CME-private\nguon.xlsx'
$data = 'D:\CME-private\ho-so-v1.jsonl'
$db = 'D:\CME-private\yeu-cau.db'
python -m server.workbook $book
python -m server.workbook $book --output $data
```

Lệnh đầu chỉ in thống kê. Lệnh sau tạo tệp riêng để cán bộ tra cứu, không ghi đè bản cũ. Công cụ dừng khi thiếu sheet, sai tiêu đề cần thiết hoặc phát hiện trùng khóa họ tên, nhóm, số. Đây là bản chụp theo lần nhập. Khi thay đổi Excel, kiểm tra lại, thu hồi phiên cũ và xuất tệp với tên phiên bản mới. Duyệt trên đúng bản đã đối chiếu vì vị trí dòng có thể thay đổi.

| Mã | Nhóm hồ sơ | Họ tên | Chuyên môn | Đơn vị | Ngày sinh | Số |
| --- | --- | --- | --- | --- | --- | --- |
| 3 | Hội nghị, hội thảo | I | N | O | J | D |
| 4 | Giấy chứng nhận | I | N | O | J | D |
| 5 | Chứng chỉ | I | N | O | J | D |
| 6 | Điều chỉnh và bổ sung | G | L | M | H | B |
| 7 | Giảng viên | I | N | O | J | D |
| 8 | Tình nguyện viên | I | K | L | J | D |

Mã `3-123` chỉ dòng 123 của nhóm 3. Danh mục, theo dõi cấp phát và báo cáo số lượng không tham gia ghép hồ sơ cá nhân. Xem cấu hình cột trong [server/workbook.py](server/workbook.py).

- Chuẩn hóa Unicode NFC, hoa thường và khoảng trắng, giữ dấu tiếng Việt. Tên được so khớp đầy đủ. Chuyên môn chỉ dùng để tính thống kê. Đơn vị công tác được lọc để hiển thị trong chi tiết của dòng đã duyệt.
- Đọc ngày Excel, ngày/tháng/năm, một số định dạng ngày tiếng Anh và ISO. Nếu tháng/ngày/năm là cách đọc duy nhất hợp lệ và khớp cả ba cột ngày, tháng, năm riêng thì lấy ngày đã đối chiếu. Nếu cả hai cách đều hợp lệ mà thứ tự mâu thuẫn, chỉ ghi hai phương án cho cán bộ kiểm tra. Ngoài ra, bỏ ngày không hợp lệ, mâu thuẫn với thành phần có giá trị ở cột tách rời hoặc ngoài khoảng từ 1900 đến năm hiện tại trừ 14. Các dòng này vẫn tra được bằng số giấy.
- `names_with_different_dobs` đếm tên có nhiều ngày sinh. `name_years_with_different_dobs` đếm tổ hợp họ tên và năm sinh có nhiều ngày sinh. `review_only_dob_rows` đếm dòng cần đối chiếu thứ tự ngày tháng. `unusable_dob_rows` đếm các dòng còn lại không thể dùng ngày sinh.
- `complete_triple_rows` đếm dòng đủ họ tên, chuyên môn, đơn vị. `repeated_triples` đếm tổ hợp xuất hiện nhiều lần. `triples_with_different_dobs` và `triples_with_different_years` chỉ so sánh các ngày sinh qua bộ lọc. Không suy ra số người từ số dòng.
- Cột **Ngày kết thúc** được ưu tiên, sau đó đến **đến ngày** khi tiêu đề, giá trị và khoảng năm hợp lệ. Nếu không có, thẻ dùng ngày cấp có ghi chú. Trường hợp thiếu cả hai được xếp cuối. Tháng lọc dựa trên ngày hiển thị trên thẻ.
- Chỉ trạng thái **Hoàn tất** của quy trình cấp được tính là hoàn tất. Các bước có trạng thái khác nằm trong **Đang xử lý**, kể cả khi đã xong bước kiểm tra thông tin. Các ô trống hoặc trạng thái chưa nhận diện nằm trong **Chưa cập nhật**. Không suy ra việc tham dự hay vai trò từ dữ liệu cấp giấy.
- Số tiết hiển thị riêng ở cạnh phải, để dấu gạch ngang nếu thiếu. Không tự đổi tiết sang giờ. Các giá trị không rõ được ghi là *Chưa cập nhật*. Tổng giờ chỉ hiện khi toàn bộ dòng được duyệt có giờ hợp lệ và không có dòng điều chỉnh.

## Đối chiếu ngày sinh mà không sửa tệp gốc

Dùng bản xuất JSONL mới từ công cụ hiện tại để có đủ các trường ngày kết thúc, số tiết và mã lỗi. Tạo mẫu CSV ngoài Git từ chính bản đó.

```powershell
$review = 'D:\CME-private\doi-chieu.csv'
$updated = 'D:\CME-private\ho-so-v2.jsonl'
python -m server.reconcile --input $data --template $review
```

Mẫu mới chỉ có mã dòng, mã kiểm tra nội dung, nhóm lỗi và một ô trống cho ngày sinh đã xác minh. Các nhóm gồm `ambiguous_swap` khi ngày, tháng có hai cách đọc, `missing` khi trống, `year_only` khi chỉ có năm, `invalid` khi sai ngày hoặc định dạng, `out_of_range` khi năm ngoài khoảng và `conflicting` khi các cột không thống nhất. Bản cũ có thể ghi `unresolved`.

1. Nhập CSV UTF-8 vào Excel dưới dạng **văn bản** cho cả bốn cột, tránh Excel tự đổi mã dòng thành ngày. Giữ nguyên các hàng, tiêu đề, dấu phẩy phân cột và ba cột đầu.
2. Tra mã dòng trên bản Excel đã kiểm tra. Chỉ điền `verified_dob` theo dạng `YYYY-MM-DD` nếu đã đối chiếu đăng ký của học viên với nguồn tin cậy. Không suy đoán từ người cùng tên. Để trống các trường hợp chưa chắc chắn. Khi có hai phương án do đảo ngày tháng, chỉ chọn một trong hai sau khi xác minh. Nếu cả hai sai, cần sửa bản nguồn đã kiểm tra và nhập lại.
3. Lưu CSV UTF-8 trong thư mục riêng. Lệnh sau tạo bản JSONL mới, giữ nguyên bản trước. Công cụ dừng khi mã dòng bị lặp, thiếu hoặc không còn khớp dữ liệu. Từ đây dùng bản mới cho cả `find` và `approve`. Nếu có yêu cầu đang chờ, chạy lại `find` với đúng bản mới trước khi duyệt.

```powershell
python -m server.reconcile --input $data --apply $review --output $updated --verified
if ($LASTEXITCODE -eq 0) { $data = $updated }
```

## Xuất bản trên GitHub Pages

Dùng kho riêng cho mã nguồn dự án. Trên nhánh `main` chỉ đưa mã nguồn, kiểm thử giả, tài liệu và cấu hình workflow. Trong **Settings → Pages → Build and deployment → Source**, chọn **GitHub Actions**. Chạy [workflow GitHub Pages](.github/workflows/pages.yml) từ **Actions** hoặc đẩy thay đổi lên `main`. Xem [hướng dẫn GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

- Khi cả hai biến dịch vụ đều trống, workflow chạy `python3 scripts/build_pages.py --production` để mở ứng dụng Google mặc định. Chạy lệnh không có `--production` khi thử giao diện mẫu với cả hai biến trống.
- Để dùng thật, triển khai máy chủ HTTPS ở bước sau trước. Đặt **Settings → Secrets and variables → Actions → Variables → New repository variable** với tên `CME_ORIGIN` và giá trị như `https://cme.example.org`. Chạy lại workflow. Giá trị này là địa chỉ công khai của dịch vụ, không kèm đường dẫn.
- [GitHub Pages phục vụ trang tĩnh](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages). Ở chế độ thật, gói xuất bản chỉ chứa một trang nhúng dịch vụ do đơn vị kiểm soát. Biểu mẫu, kết quả và API cùng nằm trên miền HTTPS riêng. Không bật CORS. Dùng tài khoản hoặc tên miền Pages do đơn vị kiểm soát, vì mọi dự án trên cùng một miền github.io có chung nguồn gốc trình duyệt. Hạn chế người được sửa kho và cấu hình triển khai.

## Máy chủ riêng

Chạy dịch vụ dưới tài khoản hạn chế quyền. Chỉ mở cổng 443 của máy chủ HTTPS cho người dùng. Dịch vụ Python chỉ lắng nghe tại 127.0.0.1, mặc định cổng 8000. Ví dụ cho PowerShell với máy chủ cùng máy với proxy.

```powershell
python -m pip install -r requirements.txt
python -m server.service serve --db $db --origin https://cme.example.org --pages https://taikhoan.github.io
```

`--pages` là nguồn gốc trang cha, không ghi tên kho hoặc dấu gạch chéo cuối. Bỏ tham số này khi cần cấm nhúng. Dùng một máy chủ trung gian có chứng chỉ TLS hợp lệ. Ví dụ phần chuyển tiếp của Nginx cho cổng 443 trực tiếp nhận kết nối người dùng.

```nginx
location / {
    access_log off;
    client_max_body_size 2k;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_pass http://127.0.0.1:8000;
}
```

Không chuyển tiếp giá trị IP do người dùng gửi. Kiểm tra cấu hình khi có nhiều tầng proxy theo [tài liệu Waitress](https://docs.pylonsproject.org/projects/waitress/en/stable/reverse-proxy.html). Tắt bộ nhớ đệm, ghi nội dung yêu cầu, ghi phản hồi và công cụ theo dõi phiên trên đường truyền. Cấu hình hạn mức tổng thể và chống lạm dụng tại proxy tùy lưu lượng thực tế. Mỗi IP có tối đa 8 lần tạo yêu cầu và 30 lần kiểm tra mỗi phút tại ứng dụng. Cân nhắc IP dùng chung của bệnh viện.

## Duyệt một lượt xem

Người tra cứu nhập **họ tên và ngày sinh đầy đủ** hoặc **họ tên, nhóm hồ sơ, số GCN/CC**. Trang cấp mã yêu cầu kể cả khi thông tin không khớp. Người dùng giữ nguyên trang để xác minh. Khi chưa duyệt, API không cho biết một người có trong danh sách hay bao nhiêu dòng phù hợp.

1. Đối chiếu danh tính trực tiếp với giấy tờ và hồ sơ đăng ký tin cậy. Kiểm tra mã trên trang thật đang mở trên chính thiết bị của người đề nghị. Không duyệt mã được chuyển tiếp, ảnh chụp hoặc chỉ dựa vào việc biết thông tin trong Excel.
2. Tại máy quản trị, nhập mã đang thấy. Lệnh `find` liệt kê các dòng khớp và tách riêng dòng nghi bị đảo ngày tháng. Chỉ duyệt các dòng khớp đã đối chiếu danh tính. Với ngày tháng còn mâu thuẫn, hãy kiểm tra lại hồ sơ gốc rồi nhập lại bản đã sửa hoặc tra từng giấy theo số. Có thể đối chiếu thêm các dòng cùng tên và ngày sinh với `--related`. Ví dụ sau dùng mã dòng minh họa.

```powershell
$ticket = Read-Host 'Mã yêu cầu'
python -m server.service find --db $db --input $data --ticket $ticket
python -m server.workbook $book --related 3-123
```

3. Xem từng dòng trong đúng bản Excel. Kiểm tra đơn vị, khóa, danh sách đăng ký, thông tin điều chỉnh và số giấy. Nếu **tất cả** các dòng khớp đúng người và được phép xem, dùng mã đối chiếu toàn bộ do `find` vừa in để duyệt một lần. Mã này chỉ cấp cho truy vấn họ tên và ngày sinh có kết quả. Nó gắn với yêu cầu và nội dung các dòng đã kiểm tra. Thay đổi tập dòng khớp sẽ khiến lệnh thất bại, cần kiểm tra lại. Dòng nghi đảo ngày tháng và thiếu ngày sinh chưa xác minh không được đưa vào.

```powershell
$check = Read-Host 'Mã đối chiếu toàn bộ'
python -m server.service approve --db $db --input $data --ticket $ticket --all-exact $check --verified
```

Nếu có hai người cùng tên và ngày sinh, giấy đã bị thay thế hoặc không thể xác nhận toàn bộ, **không duyệt toàn bộ**. Chỉ chọn các dòng có căn cứ xác nhận thuộc về đúng người. Nếu chưa đối chiếu được thì thu hồi. Với cách duyệt theo từng dòng, mã đầu tiên phải khớp yêu cầu, các dòng bổ sung phải cùng tên và ngày sinh hợp lệ. Dòng thiếu ngày sinh chỉ được duyệt riêng theo số giấy trước khi đối chiếu. Mỗi lượt chỉ sử dụng một trong hai cách duyệt.

```powershell
python -m server.service approve --db $db --input $data --ticket $ticket --refs 3-123 4-456 --verified
```

4. Người tra cứu chọn **Xem kết quả đã duyệt**. Yêu cầu tối đa 30 phút, trong đó kết quả được mở một lần trong tối đa 5 phút sau khi duyệt. Trình duyệt tự đóng kết quả sau 5 phút. Khi cần thu hồi trước lúc mở, dùng một trong hai lệnh sau.

```powershell
python -m server.service revoke --db $db --ticket $ticket
python -m server.service revoke --db $db --all
```

Cơ sở dữ liệu SQLite chứa giá trị băm đối chiếu, mã yêu cầu, hạn sử dụng và nội dung được duyệt đang chờ xem. Dữ liệu hết hạn được dọn ở lần truy cập cơ sở dữ liệu tiếp theo. Bảo vệ cả bản sao lưu và thiết bị quản trị. Không gửi địa chỉ, điện thoại, ghi chú nội bộ hoặc danh sách lớp trong kết quả. Chỉ hiện ngày sinh hợp lệ của dòng đã duyệt. Người đã mở vẫn có thể chụp màn hình. Việc xác minh của cán bộ là bắt buộc trong thiết kế này. Xem thêm [hướng dẫn phân quyền của OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

Giao diện tham khảo [trang Sinh hoạt Khoa học 2026](https://vuhoangus.github.io/shkh-2026/). Tệp [logo Bệnh viện Thống Nhất](https://vuhoangus.github.io/shkh-2026/assets/logo-bvtn.png) được lưu tại chỗ nên trình duyệt không cần liên hệ trang mẫu khi tra cứu.
