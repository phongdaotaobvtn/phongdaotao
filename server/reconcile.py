"""Đối chiếu ngày sinh còn thiếu hoặc mâu thuẫn trong bản xuất riêng của Phòng Đào tạo."""

import argparse
import csv
from datetime import date
import hashlib
import json
import os
from pathlib import Path
import re
import sys

from . import workbook


HEADER = ["ref", "digest", "issue", "verified_dob"]
ISSUES = {"missing", "year_only", "invalid", "out_of_range", "conflicting", "unresolved"}


class ReviewError(ValueError):
    """Operator-facing error that never includes the contents of a cell."""


def valid_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return False
    try:
        return 1900 <= date.fromisoformat(value).year <= date.today().year - 14
    except ValueError:
        return False


def load(source):
    """Index once, retaining the input order and binding each CSV entry to its full row."""
    if source.suffix.lower() != ".jsonl":
        raise ValueError
    rows, pending = {}, {}
    with source.open(encoding="utf-8-sig") as stream:
        for line in stream:
            row = json.loads(line)
            ref = row["ref"]
            match = re.fullmatch(r"([3-8])-[1-9][0-9]{0,6}", ref)
            if (not match or ref in rows or row["group"] != workbook.LAYOUTS[int(match[1])].group
                    or not row["name"] or not row["number"] or not isinstance(row["record"], dict)):
                raise ValueError
            rows[ref] = row
            if row["dob"] != "":
                if not valid_date(row["dob"]) or "dob_candidates" in row or "dob_issue" in row:
                    raise ValueError
                continue
            if "dob_candidates" in row:
                candidates = row["dob_candidates"]
                if (not isinstance(candidates, list) or len(set(candidates)) != len(candidates)
                        or len(candidates) != 2 or not all(map(valid_date, candidates))):
                    raise ValueError
                issue = "ambiguous_swap"
            else:
                issue = row.get("dob_issue", "unresolved")
                if issue not in ISSUES:
                    raise ValueError
            canonical = json.dumps(row, sort_keys=True, ensure_ascii=False, allow_nan=False,
                                   separators=(",", ":"))
            pending[ref] = (hashlib.sha256(canonical.encode()).hexdigest(), issue)
    if not rows:
        raise ValueError
    return rows, pending


def template(pending, destination):
    path = destination.resolve()
    if (path.suffix.lower() != ".csv" or path.is_relative_to(Path(__file__).resolve().parents[1])
            or any((parent / ".git").exists() for parent in path.parents)):
        raise ValueError
    with open(path, "x", encoding="utf-8-sig", newline="",
              opener=lambda p, flags: os.open(p, flags, 0o600)) as stream:
        writer = csv.writer(stream)
        writer.writerow(HEADER)
        for ref, (digest, issue) in pending.items():
            writer.writerow([ref, digest, issue, ""])


def apply(rows, pending, corrections, destination):
    updates = {}
    seen = set()
    with corrections.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream, strict=True)
        if corrections.suffix.lower() != ".csv" or next(reader, None) != HEADER:
            raise ReviewError("Cần tệp CSV UTF-8 giữ nguyên tiêu đề của mẫu.")
        for entry in reader:
            line = f"Dòng CSV {reader.line_num}"
            if len(entry) != len(HEADER):
                raise ReviewError(f"{line} cần đủ bốn cột.")
            ref, digest, issue, value = entry
            if ref in seen or pending.get(ref) != (digest, issue):
                raise ReviewError(f"{line} bị lặp hoặc không khớp bản xuất gốc.")
            seen.add(ref)
            if value == "":
                continue
            candidates = rows[ref].get("dob_candidates")
            if not valid_date(value):
                raise ReviewError(f"{line} cần ngày sinh hợp lệ dạng YYYY-MM-DD.")
            if candidates and value not in candidates:
                raise ReviewError(f"{line} không khớp hai cách đọc ngày và tháng. Hãy kiểm tra lại nguồn.")
            updates[ref] = value
    if seen != pending.keys():
        raise ReviewError("Mẫu thiếu dòng. Hãy giữ nguyên mọi dòng và để trống ô chưa đối chiếu.")
    if not updates:
        raise ReviewError("Chưa có ngày sinh nào được xác minh để cập nhật.")
    for ref, value in updates.items():
        rows[ref]["dob"] = value
        rows[ref].pop("dob_candidates", None)
        rows[ref].pop("dob_issue", None)
    workbook.export(rows.values(), destination)
    return len(updates)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--input", type=Path, required=True, help="Bản .jsonl riêng từ server.workbook")
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--template", type=Path, help="Tạo mẫu .csv mới bên ngoài kho Git")
    modes.add_argument("--apply", type=Path, help="Mẫu đã điền cột verified_dob")
    parser.add_argument("--output", type=Path, help="Bản .jsonl mới bên ngoài kho Git")
    parser.add_argument("--verified", action="store_true", help="Đã đối chiếu từng ngày sinh với nguồn tin cậy")
    args = parser.parse_args(argv)
    if args.template and (args.output or args.verified):
        parser.error("--template chỉ dùng cùng --input.")
    if args.apply and not (args.output and args.verified):
        parser.error("--apply cần --output và --verified sau khi đối chiếu từng dòng.")
    try:
        rows, pending = load(args.input)
        if args.template:
            template(pending, args.template)
            print(f"Có {len(pending)} dòng cần đối chiếu. Nhập CSV dưới dạng văn bản. "
                  "Giữ nguyên mọi dòng, chỉ điền verified_dob theo YYYY-MM-DD sau khi xác minh. "
                  "Để trống ô chưa xác minh.")
        else:
            count = apply(rows, pending, args.apply, args.output)
            print(f"Đã cập nhật {count} dòng. Còn {len(pending) - count} dòng cần đối chiếu.")
    except FileExistsError:
        parser.error("Tệp đích đã tồn tại. Hãy dùng tên tệp mới.")
    except ReviewError as error:
        parser.error(str(error))
    except (OSError, ValueError, TypeError, KeyError, RuntimeError, csv.Error):
        parser.error("Kiểm tra bản xuất gốc, định dạng tệp và đường dẫn đích mới ngoài kho Git.")


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    main()
