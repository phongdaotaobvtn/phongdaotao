"""Only synthetic data. No Excel application, real roster or network required."""

import io
import json
from contextlib import redirect_stdout
from datetime import date
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from server import workbook as wb


EPOCH = date(1899, 12, 30)
NAME = "Học viên thử nghiệm"


def fixture(*, wrong_header=None):
    """Minimal OOXML with shared strings, inline strings, numbers and reordered tabs."""
    data = io.BytesIO()
    book = ET.Element("workbook", {
        "xmlns": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
        "xmlns:r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    })
    sheets = ET.SubElement(book, "sheets")
    links = ET.Element("Relationships")
    with ZipFile(data, mode="w") as archive:
        archive.writestr("xl/sharedStrings.xml", f"<sst><si><t> {NAME} </t></si></sst>")
        for code, layout in reversed(list(wb.LAYOUTS.items())):
            ET.SubElement(sheets, "sheet", {"name": layout.sheet, "r:id": f"ref{code}"})
            ET.SubElement(links, "Relationship", Id=f"ref{code}", Target=f"worksheets/page{code}.xml")
            doc = ET.Element("worksheet", xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main")
            grid = ET.SubElement(doc, "sheetData")
            header = ET.SubElement(grid, "row", r=str(layout.header))
            labels = {
                layout.name: "Họ và tên\n(7)", layout.number: "SỐ CC" if code == 5 else "SỐ GCN",
                layout.dob: "Năm sinh", layout.specialty: "Chuyên môn", layout.organization: "Đơn vị công tác",
                layout.course: "Tên Lớp/Khoá học", layout.topic: "Chủ đề", layout.hours: "Quy đổi",
                layout.instructor: ("Đơn vị chịu trách nhiệm/" if code == 7 else "") + "Phụ trách khoá học",
                layout.start_date: "Từ ngày", layout.duration: "Thời gian đào tạo", layout.format: "Hình thức",
                layout.to_date: "đến ngày\n(18)", layout.end_date: "Ngày kết thúc\n(19)", layout.periods: "Số tiết (20)",
                layout.status: "Tình trạng cấp",
                **dict(zip(layout.issued, ["Ngày cấp", "Tháng cấp", "Năm cấp"])),
            }
            if wrong_header and code == 4:
                labels[getattr(layout, wrong_header)] = "Ghi chú"
            for col, label in labels.items():
                cell = ET.SubElement(header, "c", r=f"{col}{layout.header}", t="inlineStr")
                ET.SubElement(ET.SubElement(cell, "is"), "t").text = label
            idx = layout.header + 1
            row = ET.SubElement(grid, "row", r=str(idx))
            for col, kind, value in [
                (layout.number, "n", "007.0"), (layout.name, "s", "0"), (layout.dob, "str", "03/04/1990"),
                (layout.specialty, "str", "Điều  dưỡng"), (layout.organization, "str", "Đơn vị mẫu"),
                (layout.course, "str", "Lớp mô phỏng"), (layout.topic, "str", "Hội thảo mẫu"),
                (layout.instructor, "str", "Giảng viên mẫu"), (layout.format, "str", "Tập trung"),
                (layout.start_date, "str", "1/9/2026"), (layout.duration, "str", "02 ngày"),
                (layout.to_date, "str", "2/9/2026"),
                (layout.end_date, "str", "2/9/2026"), (layout.periods, "str", "04 tiết"),
                (layout.hours, "str", "1,5 giờ"), (layout.status, "str", "9.Đang phát CME"),
                (layout.issued[0], "n", "7.0"), (layout.issued[1], "n", "9"), (layout.issued[2], "n", "2026"),
                ("AZ", "str", "Nội dung nội bộ"),
            ]:
                cell = ET.SubElement(row, "c", r=f"{col}{idx}", t=kind)
                ET.SubElement(cell, "v").text = value
            archive.writestr(f"xl/worksheets/page{code}.xml", ET.tostring(doc, encoding="utf-8"))
        archive.writestr("xl/workbook.xml", ET.tostring(book, encoding="utf-8"))
        archive.writestr("xl/_rels/workbook.xml.rels", ET.tostring(links, encoding="utf-8"))
    data.seek(0)
    return data


class WorkbookTests(unittest.TestCase):
    def test_six_groups_and_minimal_records(self):
        rows = wb.read_workbook(fixture())
        self.assertEqual([r["ref"] for r in rows], ["3-5", "4-5", "5-5", "6-5", "7-14", "8-4"])
        for row in rows:
            self.assertEqual(row["name"], NAME)
            self.assertEqual(row["specialty"], "Điều dưỡng")
            self.assertEqual(row["dob"], "1990-04-03")
            self.assertEqual(row["number"], "7")
            self.assertEqual(set(row["record"]), {
                "type", "title", "date", "endDate", "periods", "status", "hours", "number",
            })
            self.assertEqual(row["record"]["number"], "07")
            self.assertEqual(row["record"]["date"], "07/09/2026")
            self.assertEqual(row["record"]["endDate"], "02/09/2026")
            self.assertEqual(row["record"]["periods"], "4 tiết")
            self.assertEqual(row["record"]["hours"], "1,5 giờ")
            self.assertEqual(row["record"]["status"], "Đang phát CME")
            self.assertEqual(row["detail"], {
                "organization": "Đơn vị mẫu", "instructor": "Giảng viên mẫu",
                "startDate": "01/09/2026", "toDate": "02/09/2026", "duration": "02 ngày",
                "format": "Tập trung", "topic": "Hội thảo mẫu",
            })
            self.assertEqual(row["record"]["title"],
                             "Hội thảo mẫu" if row["group"] == "conference" else "Lớp mô phỏng")
            self.assertNotIn("Nội dung nội bộ", str(row))

    def test_invalid_header_prevents_exposing_neighboring_columns(self):
        for col in ("course", "periods", "end_date", "to_date", "start_date", "instructor",
                    "organization", "duration", "format"):
            with self.subTest(col=col), self.assertRaises(ValueError):
                wb.read_workbook(fixture(wrong_header=col))

    def test_prefer_end_date_then_verified_to_date_only(self):
        row = {"D": "3", "I": NAME, "J": "1990", "W": "01/09/2026", "X": "2/9/2026", "Y": "4 tiết"}
        self.assertEqual(wb.convert(3, 9, row, EPOCH)["record"]["endDate"], "02/09/2026")
        row["Y"] = "03/09/2026"
        self.assertEqual(wb.convert(3, 9, row, EPOCH)["record"]["endDate"], "03/09/2026")
        row.update(Y="", X="31/02/2026")
        self.assertEqual(wb.convert(3, 9, row, EPOCH)["record"]["endDate"], "")

    def test_periods_and_end_date_are_independent_of_hours_and_issue_date(self):
        serial = f"{(date(2026, 6, 15) - EPOCH).days}.0"
        data = {"D": "01", "I": NAME, "J": "1990", "X": serial, "Y": "16.0", "Z": "12 giờ"}
        record = wb.convert(4, 7, data, EPOCH)["record"]
        self.assertEqual((record["endDate"], record["date"]), ("15/06/2026", ""))
        self.assertEqual((record["periods"], record["hours"]), ("16 tiết", "12 giờ"))
        shifted = dict(data, X="4 tiết", Y=serial, Z="4 tiết")
        record = wb.convert(4, 8, shifted, EPOCH)["record"]
        self.assertEqual((record["periods"], record["hours"], record["endDate"]), ("4 tiết", "", ""))
        self.assertEqual(wb.convert(5, 8, shifted, EPOCH)["record"]["periods"], "")
        for invalid in ("4", "4 tiết nội bộ", "0 tiết", "4,5 tiết", "46333 tiết"):
            row = wb.convert(4, 9, dict(shifted, Z=invalid), EPOCH)
            self.assertEqual(row["record"]["periods"], "")
        for invalid in ("31/02/2026", "20 và 21/12/2026", "15/10/1890", "01/01/2099"):
            row = wb.convert(4, 9, dict(data, X=invalid), EPOCH)
            self.assertEqual(row["record"]["endDate"], "")

    def test_dates_and_conflicting_parts(self):
        day = date(1990, 4, 3)
        for value in ("3/4/1990", "03-04-1990", "3.4.1990.", "03/04/'1990", "3rd April 1990",
                      "April 3rd 1990", f"{(day - EPOCH).days}.0"):
            self.assertEqual(wb.read_date(value, EPOCH), day)
        for invalid in ("1990", "04/23/1990", "31/02/1990", "01/02/2099", "01/02/1889"):
            self.assertEqual(wb.convert(3, 5, {"I": NAME, "D": "18", "J": invalid}, EPOCH)["dob"], "")

    def test_reversal_needs_exact_corroboration(self):
        columns = ("K", "L", "M")
        parts = {"K": "23.0", "L": "4.0", "M": "1990.0"}
        self.assertEqual(wb.birth_fields("4/23/1990", parts, columns, EPOCH),
                         {"dob": "1990-04-23", "dob_swapped": True})
        self.assertEqual(wb.birth_fields("23/04/1990", parts, columns, EPOCH), {"dob": "1990-04-23"})
        for raw in ("", "1990", "4/23/1991", "4/22/1990", "4/231990"):
            self.assertEqual(wb.birth_fields(raw, parts, columns, EPOCH)["dob"], "")
        for col in columns:
            partial = {k: v for k, v in parts.items() if k != col}
            self.assertEqual(wb.birth_fields("4/23/1990", partial, columns, EPOCH)["dob"], "")
            self.assertEqual(wb.birth_fields("03/05/1991", {col: parts[col]}, columns, EPOCH)["dob"], "")

    def test_dob_issue_is_private_and_raw_values_are_not_exported(self):
        base = {"D": "5", "I": NAME, "U": "Hội thảo thử", "K": "3", "L": "4", "M": "1991"}
        raw = ["", "1991.0", "31/04/1991", "04/03/1899", "02/04/1991", "04/03/1991"]
        rows = [wb.convert(3, i, dict(base, J=value), EPOCH) for i, value in enumerate(raw, 5)]
        report = wb.summarize(rows)
        for issue in ("missing", "year_only", "invalid", "out_of_range", "conflicting", "review_only"):
            self.assertEqual(report[f"{issue}_dob_rows"], 1)
        self.assertEqual(report["unusable_dob_rows"], 5)
        self.assertEqual(report["valid_dob_rows"], 0)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.jsonl"
            wb.export(rows, path)
            text = path.read_text(encoding="utf-8")
            for value in raw[1:] + ["dob_swapped"]:
                self.assertNotIn(value, text)
            exported = [json.loads(line) for line in text.splitlines()]
            self.assertEqual([entry.get("dob_issue") for entry in exported],
                             ["missing", "year_only", "invalid", "out_of_range", "conflicting", None])
            for row in exported:
                self.assertTrue(set(row["record"]).isdisjoint({"dob", "dob_issue", "dob_candidates"}))

    def test_ambiguous_swaps_are_private_review_only(self):
        values = {"I": NAME, "D": "01", "J": "03/04/1990", "K": "4.0", "L": "3.0", "M": "1990.0"}
        row = wb.convert(3, 5, values, EPOCH)
        self.assertEqual(row["dob"], "")
        self.assertEqual(row["dob_candidates"], ["1990-04-03", "1990-03-04"])
        self.assertEqual(wb.related([row], "3-5"), [])
        swapped = wb.convert(3, 6, dict(values, J="03/14/1990", K="14"), EPOCH)
        missing = wb.convert(3, 7, dict(values, J="1990"), EPOCH)
        report = wb.summarize([row, swapped, missing])
        for key in ("valid_dob_rows", "unambiguous_swap_rows", "review_only_dob_rows", "unusable_dob_rows"):
            self.assertEqual(report[key], 1)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "private.jsonl"
            wb.export([row, swapped], path)
            review, confirmed = map(json.loads, path.read_text(encoding="utf-8").splitlines())
            self.assertEqual(review["dob_candidates"], row["dob_candidates"])
            self.assertEqual(set(confirmed), {"ref", "name", "dob", "group", "number", "record", "detail"})
            self.assertEqual(set(review), set(confirmed) | {"dob_candidates"})

    def test_skip_headings_and_unsafe_output(self):
        self.assertIsNone(wb.convert(5, 227, {"D": "4", "I": "Tổng số học viên"}, EPOCH))
        self.assertIsNone(wb.convert(3, 54, {"D": "4"}, EPOCH))
        row = wb.convert(3, 10, {
            "I": NAME, "J": "1/1/1990", "D": "5", "T": "<script>nội bộ</script>", "U": "46333.0",
            "AJ": "9.Đang phát CME nội bộ", "AA": "5 tiết", "AE": "14", "AF": "4", "AG": "26",
        }, EPOCH)
        info = row["record"]
        self.assertEqual(info["title"], info["type"])
        self.assertEqual([info[k] for k in ("hours", "date", "status")], ["", "", ""])

    def test_duplicates_and_related_are_not_identity_decisions(self):
        rows = wb.read_workbook(fixture())
        rows[1]["dob"] = "1991-04-03"
        rows[2]["dob"] = ""
        rows[3]["organization"] = ""
        rows[4]["name"] = NAME.upper()
        summary = wb.summarize(rows)
        self.assertEqual(summary["distinct_names"], 1)
        self.assertEqual(summary["complete_triple_rows"], 5)
        self.assertEqual(summary["complete_triple_dob_rows"], 4)
        self.assertEqual(summary["triples_with_different_dobs"], 1)
        self.assertEqual(summary["triples_with_different_years"], 1)
        self.assertEqual(summary["repeated_name_number"], 1)
        self.assertEqual(summary["repeated_name_group_number"], 0)
        self.assertEqual(summary["names_with_different_dobs"], 1)
        self.assertEqual(summary["name_years_with_different_dobs"], 0)
        self.assertEqual(summary["distinct_name_dob"], 2)
        self.assertEqual(summary["repeated_name_dob"], 1)
        self.assertEqual(summary["repeated_name_dob_rows"], 4)
        self.assertEqual(wb.related(rows, "5-5"), [])
        self.assertEqual(wb.related(rows, "7-14"), ["7-14", "3-5", "6-5", "8-4"])
        rows[1].update(dob="1990-06-07", name="  " + NAME.upper().replace(" ", "  "))
        self.assertEqual(wb.summarize(rows)["name_years_with_different_dobs"], 1)

    def test_cli_private_export_and_no_personal_output(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "example.xlsx"
            target = Path(directory) / "example.jsonl"
            source.write_bytes(fixture().getvalue())
            output = io.StringIO()
            with patch("sys.argv", ["workbook", str(source), "--output", str(target)]), redirect_stdout(output):
                wb.main()
            self.assertNotIn(NAME, output.getvalue())
            self.assertEqual(json.loads(output.getvalue())["total"]["rows"], 6)
            self.assertEqual(len(target.read_text(encoding="utf-8").splitlines()), 6)
            with self.assertRaises(FileExistsError):
                wb.export([], target)
            (Path(directory) / ".git").mkdir()
            with self.assertRaises(ValueError):
                wb.export([], Path(directory) / "published.jsonl")


if __name__ == "__main__":
    unittest.main()
