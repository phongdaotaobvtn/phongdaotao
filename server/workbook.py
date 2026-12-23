"""Kiểm tra tệp Excel CME và tạo dữ liệu riêng cho cán bộ duyệt yêu cầu."""

import argparse
from collections import Counter, defaultdict
from datetime import date, timedelta
from io import BytesIO
import json
import os
from pathlib import Path
import posixpath
import re
import sys
from typing import NamedTuple
import unicodedata
import xml.etree.ElementTree as ET
from zipfile import BadZipFile, ZipFile


class Layout(NamedTuple):
    sheet: str
    group: str
    label: str
    header: int
    number: str
    name: str
    dob: str
    parts: tuple
    specialty: str
    organization: str
    format: str
    topic: str
    course: str
    duration: str
    start_date: str
    to_date: str
    end_date: str
    periods: str
    hours: str
    instructor: str
    issued: tuple
    status: str


# Stable reference prefixes are independent of the current worksheet order.
# The catalogue, progress tracker and summary have no individual credentials.
LAYOUTS = {
    3: Layout("1. Hội nghị- hội thảo-2026", "conference", "Hội nghị, hội thảo", 4,
              "D", "I", "J", ("K", "L", "M"), "N", "O",
              "S", "T", "U", "V", "W", "X", "Y", "Z", "AA", "AC", ("AE", "AF", "AG"), "AJ"),
    4: Layout("2.GCN-2026", "certificate", "Giấy chứng nhận", 4,
              "D", "I", "J", ("K", "L", "M"), "N", "O",
              "R", "S", "T", "U", "V", "W", "X", "Y", "Z", "AB", ("AD", "AE", "AF"), "AI"),
    5: Layout("3.CHỨNG CHỈ-2026", "diploma", "Chứng chỉ", 4,
              "D", "I", "J", ("K", "L", "M"), "N", "O",
              "R", "S", "T", "U", "V", "W", "X", "Y", "Z", "AB", ("AC", "AD", "AE"), "AH"),
    6: Layout("5.Điều chỉnh và bổ sung", "adjustment", "Điều chỉnh và bổ sung", 4,
              "B", "G", "H", ("I", "J", "K"), "L", "M",
              "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Z", ("AB", "AC", "AD"), "AG"),
    7: Layout("6. GCN CHO GV CÁC LỚP", "teacher", "Giấy chứng nhận giảng viên", 13,
              "D", "I", "J", ("K", "L", "M"), "N", "O",
              "R", "S", "T", "U", "V", "W", "X", "Y", "Z", "AB", ("AD", "AE", "AF"), "AI"),
    8: Layout("4.TINH NGUYEN VIEN-2026", "volunteer", "Tình nguyện viên", 3,
              "D", "I", "J", (), "K", "L",
              "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Z", ("AB", "AC", "AD"), "AG"),
}
DETAIL_FIELDS = ("organization", "instructor", "startDate", "duration", "format", "topic", "toDate")
MONTHS = "january february march april may june july august september october november december".split()
STATUSES = {
    "1.đang kiểm tra thông tin": "Đang kiểm tra thông tin",
    "2.đã hoàn tất kiểm tra thông tin": "Đã hoàn tất kiểm tra thông tin",
    "2.đã hoàn tất cập nhật": "Đã hoàn tất cập nhật",
    "3.đã chuyển dữ liệu làm cme": "Đã chuyển dữ liệu làm CME",
    "4.đã gửi lại file cme.pdf": "Đã gửi lại tệp CME",
    "4.đã gửi lại file pdf cme": "Đã gửi lại tệp CME",
    "5.đã nhận file cme pdf": "Đã nhận tệp CME",
    "6.đã in cme": "Đã in CME",
    "7.đang trình ký": "Đang trình ký",
    "9.đang phát cme": "Đang phát CME",
    "9.hoàn tất": "Hoàn tất",
    "10.hoàn tất": "Hoàn tất",
}


def clean(value):
    return unicodedata.normalize("NFC", " ".join(value.split()))


def xml(book, path):
    """Read bounded XML only. Never resolve external links, run macros or extract files."""
    info = book.getinfo(path)
    if info.file_size > 32 * 1024 * 1024:
        raise ValueError("Thành phần Excel quá lớn.")
    data = book.read(info)
    if b"<!DOCTYPE" in data or b"\x00" in data:
        raise ValueError("Định dạng XML không được hỗ trợ.")
    return data


def string_value(element):
    # Both simple strings and rich text runs. Ignore phonetic annotations.
    return clean("".join(node.text or "" for node in element.findall("{*}t") + element.findall("{*}r/{*}t")))


def worksheet_rows(book, path, shared):
    stream = BytesIO(xml(book, path))
    previous = 0
    for _, row in ET.iterparse(stream):
        if row.tag.rsplit("}", 1)[-1] != "row":
            continue
        index = int(row.attrib["r"])
        if index <= previous:
            raise ValueError("Mã dòng không hợp lệ.")
        previous = index
        cells = {}
        for cell in row.findall("{*}c"):
            address = re.fullmatch(r"([A-Z]+)([0-9]+)", cell.attrib["r"])
            if not address or int(address[2]) != index or address[1] in cells:
                raise ValueError("Địa chỉ ô không hợp lệ.")
            if cell.find("{*}f") is not None:
                continue
            kind = cell.get("t", "n")
            value = cell.findtext("{*}v", default="")
            if kind == "s":
                if not value.isdecimal() or int(value) >= len(shared):
                    raise ValueError("Chỉ mục chuỗi không hợp lệ.")
                value = shared[int(value)]
            elif kind == "inlineStr":
                inline = cell.find("{*}is")
                value = string_value(inline) if inline is not None else ""
            elif kind not in ("n", "str", "d"):
                continue
            cells[address[1]] = clean(value)
        row.clear()
        yield index, cells


def verify_header(layout, cells):
    instructor = "phụ trách khoá học"
    if layout.group == "teacher":
        instructor = "đơn vị chịu trách nhiệm/" + instructor
    expected = {
        layout.number: "số cc" if layout.group == "diploma" else "số gcn",
        layout.name: "họ và tên", layout.dob: ("ngày sinh", "ngày tháng năm sinh", "năm sinh"),
        layout.specialty: "chuyên môn", layout.organization: "đơn vị công tác",
        layout.instructor: (instructor, instructor.replace("khoá", "khóa")),
        layout.format: "hình thức", layout.duration: "thời gian đào tạo", layout.start_date: "từ ngày",
        layout.topic: "chủ đề", layout.course: "tên lớp/", layout.hours: "quy đổi",
        layout.to_date: "đến ngày", layout.end_date: "ngày kết thúc", layout.periods: "số tiết",
        layout.status: "tình trạng cấp",
        **dict(zip(layout.issued, ("ngày cấp", "tháng cấp", "năm cấp"))),
    }
    if any(not cells.get(col, "").casefold().startswith(prefix) for col, prefix in expected.items()):
        raise ValueError("Cấu trúc bảng đã thay đổi.")


def integer(value):
    return int(value.split(".")[0]) if re.fullmatch(r"[0-9]{1,20}(?:\.0+)?", value) else 0


def parts_date(cells, columns):
    if not columns:
        return None
    day, month, year = (integer(cells.get(col, "")) for col in columns)
    try:
        return date(year, month, day) if 1000 <= year <= 9999 else None
    except (ValueError, OverflowError):
        return None


def read_date(value, epoch):
    value = value.casefold().rstrip(".").replace("'", "")
    try:
        if 10000 <= integer(value) <= 99999:
            return epoch + timedelta(days=integer(value))
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            return date.fromisoformat(value)
        if match := re.fullmatch(r"(\d{1,2})[./-](\d{1,2})[./-](\d{4})", value):
            return date(int(match[3]), int(match[2]), int(match[1]))
        value = re.sub(r"(?<=\d)(?:st|rd|nd|th)\b", "", value)
        if match := re.fullmatch(r"(?:(\d{1,2}) ([a-z]+)|([a-z]+) (\d{1,2})) (\d{4})", value):
            return date(int(match[5]), MONTHS.index(match[2] or match[3]) + 1, int(match[1] or match[4]))
    except ValueError:
        pass
    return None


def birth_fields(raw, cells, columns, epoch):
    """Resolve an explicit D/M reversal only when all three separate cells corroborate it."""
    birth = read_date(raw, epoch)
    parts = parts_date(cells, columns)
    latest = date.today().year - 14
    numeric = re.fullmatch(r"([0-9]{1,2})/([0-9]{1,2})/([0-9]{4})", raw)
    if (numeric and parts and 1900 <= parts.year <= latest and parts.day != parts.month
            and tuple(map(int, numeric.groups())) == (parts.month, parts.day, parts.year)):
        if parts.day > 12:
            return {"dob": parts.isoformat(), "dob_swapped": True}
        # Both interpretations are valid. Neither is used as a search key.
        return {"dob": "", "dob_candidates": [birth.isoformat(), parts.isoformat()]}
    if birth and 1900 <= birth.year <= latest:
        # A partially filled set of columns can still contradict the combined date.
        checks = ((birth.day, 1, 31), (birth.month, 1, 12), (birth.year, 1000, 9999))
        for col, (expected, low, high) in zip(columns, checks):
            part = integer(cells.get(col, ""))
            if low <= part <= high and part != expected:
                return {"dob": "", "dob_issue": "conflicting"}
        return {"dob": birth.isoformat()}
    issue = "invalid"
    if not raw:
        issue = "missing"
    elif re.fullmatch(r"[0-9]{4}(?:\.0+)?", raw):
        issue = "year_only"
    elif birth:
        issue = "out_of_range"
    return {"dob": "", "dob_issue": issue}


def read_periods(layout, cells):
    value = cells.get(layout.periods, "")
    label = re.compile(r"([0-9]{1,4})\s*tiết", re.I)
    match = label.fullmatch(value)
    count = int(match[1]) if match else integer(value)
    # Some GCN rows contain a date serial under Số tiết and explicit periods under Quy đổi.
    if layout.group == "certificate" and not 1 <= count <= 9999:
        shifted = label.fullmatch(cells.get(layout.hours, ""))
        count = int(shifted[1]) if shifted else 0
    return f"{count} tiết" if 1 <= count <= 9999 else ""


def safe_title(value, limit=500):
    if (len(value) > limit or not any(ch.isalpha() for ch in value)
            or value.startswith(("=", "+", "-", "@"))
            or re.search(r"[<>@]|://|www\.|(?:\d[\s()./-]*){8}|\.(?:vn|com|org|net|edu|io|ly|gov)\b", value, re.I)
            or re.search(r"\b(?:ghi chú|nội bộ|liên hệ|điện thoại|sđt|e-?mail|địa chỉ|đ/c|số nhà|zalo|notes?)\b", value, re.I)
            or re.search(r"^(?:số\s*)?\d+[a-z]?(?:/\d+[a-z]?)*[ ,]|(?:^|, )(?:đường|hẻm|ngõ|khu phố) ", value, re.I)
            or any(unicodedata.category(ch).startswith("C") for ch in value)):
        return ""
    return value


def training_date(value, epoch):
    parsed = read_date(value, epoch)
    return parsed if parsed and 2000 <= parsed.year <= date.today().year + 1 else None


def formatted(value):
    return value.strftime("%d/%m/%Y") if value else ""


def duration(value):
    match = re.fullmatch(r"([0-9]{1,4}(?:[,.][0-9]{1,2})?)\s*"
                         r"(phút|giờ|tiết|buổi|ngày|tuần|tháng|năm|minutes?|hours?|days?|weeks?|months?|years?)",
                         value.casefold())
    if not match or not re.search("[1-9]", match[1]):
        return ""
    return match[1].replace(".", ",") + " " + match[2]


def convert(prefix, row, cells, epoch):
    layout = LAYOUTS[prefix]
    name = cells.get(layout.name, "")
    number = integer(cells.get(layout.number, ""))
    raw_dob = cells.get(layout.dob, "")
    course = cells.get(layout.course, "")
    # Some embedded section headings also contain a number and a class label.
    if not name or not number or not (raw_dob or course or layout.group == "teacher"):
        return None
    issued = parts_date(cells, layout.issued)
    start = training_date(cells.get(layout.start_date, ""), epoch)
    to = training_date(cells.get(layout.to_date, ""), epoch)
    if start and to and start > to:
        start = to = None
    end = training_date(cells.get(layout.end_date, ""), epoch) or to
    topic = safe_title(cells.get(layout.topic, ""))
    course = safe_title(course)
    first, second = (topic, course) if layout.group == "conference" else (course, topic)
    value = cells.get(layout.hours, "")
    # A shifted GCN row puts the written-out hours in the instructor column.
    shifted = layout.group == "certificate" and re.search(r"\btiết\b", value, re.I)
    instructor = "" if shifted else safe_title(cells.get(layout.instructor, ""), 200)
    if value.casefold() == "hai giờ":
        value = "2 giờ"
    hours = re.fullmatch(r"(\d{1,4}(?:[,.]\d{1,2})?)\s*giờ", value, re.I)
    status = re.sub(r"^(\d+)\.\s*", r"\1.", cells.get(layout.status, "").casefold())
    return {
        "ref": f"{prefix}-{row}", "name": name, **birth_fields(raw_dob, cells, layout.parts, epoch),
        "specialty": cells.get(layout.specialty, ""), "organization": cells.get(layout.organization, ""),
        "group": layout.group, "number": str(number),
        "detail": {
            "organization": safe_title(cells.get(layout.organization, ""), 250),
            "instructor": instructor, "startDate": formatted(start),
            "duration": duration(cells.get(layout.duration, "")),
            "format": safe_title(cells.get(layout.format, ""), 200),
            "topic": topic, "toDate": formatted(to),
        },
        "record": {
            "type": layout.label, "title": first or second or layout.label,
            "number": str(number).zfill(2), "date": formatted(issued),
            "endDate": formatted(end), "periods": read_periods(layout, cells),
            "hours": hours[1].replace(".", ",") + " giờ" if hours else "",
            "status": STATUSES.get(status, ""),
        },
    }


def read_workbook(source):
    rows = []
    with ZipFile(source) as book:
        workbook = ET.fromstring(xml(book, "xl/workbook.xml"))
        props = workbook.find("{*}workbookPr")
        mac = props is not None and props.get("date1904") in ("1", "true")
        epoch = date(1904, 1, 1) if mac else date(1899, 12, 30)
        relations = ET.fromstring(xml(book, "xl/_rels/workbook.xml.rels"))
        paths = {link.attrib["Id"]: posixpath.normpath(posixpath.join("xl", link.attrib["Target"])).lstrip("/")
                 for link in relations if link.get("TargetMode") != "External"}
        sheets = {sheet.attrib["name"]: sheet.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
                  for sheet in workbook.findall("{*}sheets/{*}sheet")}
        shared = []
        if "xl/sharedStrings.xml" in book.namelist():
            shared = [string_value(item) for item in ET.fromstring(xml(book, "xl/sharedStrings.xml"))]
        for prefix, layout in LAYOUTS.items():
            path = paths[sheets[layout.sheet]]
            if not path.startswith("xl/worksheets/"):
                raise ValueError("Thiếu trang tính.")
            verified = False
            for index, cells in worksheet_rows(book, path, shared):
                if index == layout.header:
                    verify_header(layout, cells)
                    verified = True
                elif index > layout.header and verified:
                    item = convert(prefix, index, cells, epoch)
                    if item:
                        rows.append(item)
            if not verified:
                raise ValueError("Không tìm thấy tiêu đề.")
    return rows


def summarize(rows):
    names, by_number, by_group = Counter(), Counter(), Counter()
    by_dob = Counter()
    triples = Counter()
    births = defaultdict(set)
    for row in rows:
        name, specialty, org = (clean(row[k]).casefold() for k in ("name", "specialty", "organization"))
        names[name] += 1
        by_number[name, row["number"]] += 1
        by_group[name, row["group"], row["number"]] += 1
        if row["dob"]:
            by_dob[name, row["dob"]] += 1
        if specialty and org:
            key = name, specialty, org
            triples[key] += 1
            if row["dob"]:
                births[key].add(row["dob"])

    def repeated(counter):
        return sum(count > 1 for count in counter.values())

    review = sum(bool(r.get("dob_candidates")) for r in rows)
    issues = Counter(row.get("dob_issue") for row in rows)
    return {
        "rows": len(rows), "distinct_names": len(names), "repeated_names": repeated(names),
        "missing_specialty": sum(not r["specialty"] for r in rows),
        "missing_organization": sum(not r["organization"] for r in rows),
        "complete_triple_rows": triples.total(), "distinct_triples": len(triples),
        "repeated_triples": repeated(triples),
        "valid_dob_rows": by_dob.total(),
        "unambiguous_swap_rows": sum(bool(r.get("dob_swapped")) for r in rows),
        "review_only_dob_rows": review,
        "unusable_dob_rows": len(rows) - by_dob.total() - review,
        "missing_dob_rows": issues["missing"],
        "year_only_dob_rows": issues["year_only"],
        "invalid_dob_rows": issues["invalid"],
        "out_of_range_dob_rows": issues["out_of_range"],
        "conflicting_dob_rows": issues["conflicting"],
        "names_with_different_dobs": repeated(Counter(name for name, dob in by_dob)),
        "name_years_with_different_dobs": repeated(Counter((name, dob[:4]) for name, dob in by_dob)),
        "distinct_name_dob": len(by_dob), "repeated_name_dob": repeated(by_dob),
        "repeated_name_dob_rows": sum(n for n in by_dob.values() if n > 1),
        "complete_triple_dob_rows": sum(bool(r["specialty"] and r["organization"] and r["dob"]) for r in rows),
        "triples_with_different_dobs": sum(len(dates) > 1 for dates in births.values()),
        "triples_with_different_years": sum(len({d[:4] for d in dates}) > 1 for dates in births.values()),
        "repeated_name_number": repeated(by_number),
        "repeated_name_group_number": repeated(by_group),
    }


def related(rows, ref):
    base = next((r for r in rows if r["ref"] == ref), None)
    if not base or not base["dob"]:
        return []
    return [ref] + [r["ref"] for r in rows if r["ref"] != ref and r["dob"] == base["dob"]
                    and r["name"].casefold() == base["name"].casefold()]


def export(rows, destination):
    path = destination.resolve()
    if (path.suffix.lower() != ".jsonl" or path.is_relative_to(Path(__file__).resolve().parents[1])
            or any((parent / ".git").exists() for parent in path.parents)):
        raise ValueError("Chỉ ghi tệp .jsonl ngoài kho Git.")
    with open(path, "x", encoding="utf-8", opener=lambda p, flags: os.open(p, flags, 0o600)) as stream:
        for row in rows:
            private = {k: row[k] for k in ("ref", "name", "dob", "group", "number", "record")}
            # Older JSONL inputs passed through reconcile may predate the private details.
            if "detail" in row:
                private["detail"] = {key: row["detail"][key] for key in DETAIL_FIELDS}
                if not all(isinstance(value, str) for value in private["detail"].values()):
                    raise ValueError("Chi tiết hồ sơ không hợp lệ.")
            if row.get("dob_candidates"):
                private["dob_candidates"] = row["dob_candidates"]
            elif row.get("dob_issue"):
                private["dob_issue"] = row["dob_issue"]
            stream.write(json.dumps(private, ensure_ascii=False) + "\n")


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--output", type=Path, help="Tệp .jsonl mới trong thư mục riêng ngoài kho Git.")
    options.add_argument("--related", help="Liệt kê các mã dòng cùng họ tên và ngày sinh để đối chiếu thủ công.")
    args = parser.parse_args()
    try:
        rows = read_workbook(args.workbook)
        if args.related:
            print(" ".join(related(rows, args.related)))
            return
        report = {layout.group: summarize([r for r in rows if r["group"] == layout.group])
                  for layout in LAYOUTS.values()}
        report["total"] = summarize(rows)
        print(json.dumps(report, indent=2))
        if args.output:
            if not rows or report["total"]["repeated_name_group_number"]:
                parser.error("Dữ liệu trống hoặc trùng họ tên, nhóm và số. Cần kiểm tra lại trước khi xuất.")
            export(rows, args.output)
    except (OSError, BadZipFile, ET.ParseError, ValueError, KeyError, RuntimeError):
        parser.error("Kiểm tra tệp Excel, cấu trúc 6 trang hồ sơ và đường dẫn .jsonl mới ngoài kho Git.")


if __name__ == "__main__":
    main()
