"""Private CME portal. Only the local operator can approve and revoke access."""

import argparse
from contextlib import contextmanager
from datetime import date, datetime
import hashlib
from http import HTTPStatus
from ipaddress import ip_address
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import sys
import tempfile
import time
import unicodedata
from urllib.parse import urlsplit


FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/logo-bvtn.png": ("logo-bvtn.png", "image/png"),
}
LEGACY_FIELDS = ("type", "title", "number", "date", "hours", "status")
FIELDS = LEGACY_FIELDS + ("periods", "endDate")
DETAIL_FIELDS = ("organization", "instructor", "startDate", "duration", "format", "topic", "toDate")
LINK = re.compile(r"//[\w.-]|\b(?:https?|ftp|mailto|file|tel|javascript|data):|\bwww\.|@", re.I)
GROUPS = {"conference", "certificate", "diploma", "adjustment", "teacher", "volunteer"}
BY_NUMBER = ("name", "group", "number")
BY_BIRTH = ("name", "dob")
DEMO_INPUT = {
    "name": "Nguyễn Minh An", "group": "conference", "number": "0123", "dob": "1990-04-03",
}
SECOND_DEMO_INPUT = {
    "name": "Nguyễn Minh An", "group": "diploma", "number": "0168", "dob": "1992-09-18",
}
LIMITS = {"/api/request": 8, "/api/lookup": 30}
WINDOW = 60
REQUEST_TTL = 30 * 60
APPROVED_TTL = 5 * 60
DEMO_RECORDS = [
    dict(type="Hội nghị, hội thảo", title="An toàn người bệnh trong thực hành lâm sàng",
         number="0123", date="12/08/2026", hours="1,5 giờ", status="Hoàn tất",
         periods="4 tiết", endDate="11/08/2026"),
    dict(type="Giấy chứng nhận", title="Cập nhật kỹ năng cấp cứu cơ bản",
         number="002-DEMO", date="05/07/2026", hours="16 giờ", status="Đang trình ký",
         periods="16 tiết", endDate="03/07/2026"),
    dict(type="Chứng chỉ", title="Chăm sóc và theo dõi người bệnh sau phẫu thuật",
         number="003-DEMO", date="20/05/2026", hours="40 giờ", status="Đang phát CME",
         periods="40 tiết", endDate="18/05/2026"),
]
SECOND_DEMO_RECORDS = [
    dict(type="Chứng chỉ", title="Thực hành kiểm soát nhiễm khuẩn",
         number="0168", date="21/09/2026", hours="24 giờ", status="Hoàn tất",
         periods="24 tiết", endDate="20/09/2026"),
]
DEMO_DETAILS = {
    "0123": dict(organization="Bệnh viện Mẫu A", instructor="Nhóm giảng viên an toàn người bệnh",
                 startDate="11/08/2026", duration="1 ngày", format="Hội thảo khoa học",
                 topic="Nhận diện và phòng ngừa sự cố y khoa", toDate="11/08/2026"),
    "002-DEMO": dict(organization="Bệnh viện Mẫu A", instructor="Nhóm giảng viên cấp cứu",
                     startDate="02/07/2026", duration="2 ngày", format="Khóa đào tạo",
                     topic="Xử trí cấp cứu ban đầu", toDate="03/07/2026"),
    "003-DEMO": dict(organization="Bệnh viện Mẫu A", instructor="Nhóm giảng viên điều dưỡng",
                     startDate="14/05/2026", duration="5 ngày", format="Đào tạo thực hành",
                     topic="Theo dõi và chăm sóc sau mổ", toDate="18/05/2026"),
    "0168": dict(organization="Bệnh viện Mẫu B", instructor="Nhóm giảng viên kiểm soát nhiễm khuẩn",
                 startDate="18/09/2026", duration="3 ngày", format="Đào tạo thực hành",
                 topic="Phòng ngừa lây nhiễm trong cơ sở y tế", toDate="20/09/2026"),
}


def display_name(value):
    if not isinstance(value, str) or len(value) > 350 or not value.strip() or "\0" in value:
        raise ValueError("Trường văn bản không hợp lệ.")
    return unicodedata.normalize("NFC", " ".join(value.split()))


def normalize(value):
    return display_name(value).casefold()


def fingerprint(ticket, row, fields):
    # Correlate a request with a workbook row without storing the submitted fields.
    name = normalize(row["name"])
    if fields == BY_NUMBER:
        number, group = row["number"], row["group"]
        if not isinstance(number, str) or not re.fullmatch(r"[0-9]{1,20}", number.strip()):
            raise ValueError("Số không hợp lệ.")
        if not int(number) or not isinstance(group, str) or group not in GROUPS:
            raise ValueError("Nhóm hoặc số không hợp lệ.")
        values = (ticket, name, group, str(int(number)))
    else:
        dob = row["dob"]
        if (not isinstance(dob, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", dob)
                or date.fromisoformat(dob) >= date.today()):
            raise ValueError("Ngày sinh không hợp lệ.")
        values = (ticket, name, dob)
    data = "\0".join(values)
    return hashlib.sha256(data.encode("utf-8")).digest()


def matches(ticket, row, expected):
    for fields in (BY_NUMBER, BY_BIRTH):
        if fields == BY_BIRTH and row.get("dob_candidates"):
            continue
        try:
            if fingerprint(ticket, row, fields) == expected:
                return True
        except (KeyError, ValueError):
            # Some sheets lack a date of birth or document number.
            continue
    return False


def rows(source):
    with source.open(encoding="utf-8-sig") as stream:
        for line in stream:
            yield json.loads(line)


def confirmed_birth(row):
    if row["dob"] == "" or row.get("dob_candidates"):
        return None
    if not isinstance(row["dob"], str):
        raise ValueError("Ngày sinh không hợp lệ.")
    birth = date.fromisoformat(row["dob"])
    if birth.isoformat() != row["dob"] or birth >= date.today():
        raise ValueError("Ngày sinh không hợp lệ.")
    return birth


def display_record(row):
    """Project one authorized private row onto the public-facing record schema."""
    record = row["record"]
    if not isinstance(record, dict) or set(record) not in (set(LEGACY_FIELDS), set(FIELDS)):
        raise ValueError("Dữ liệu hiển thị không hợp lệ.")
    detail = row.get("detail", dict.fromkeys(DETAIL_FIELDS, ""))
    if not isinstance(detail, dict) or set(detail) != set(DETAIL_FIELDS):
        raise ValueError("Chi tiết hồ sơ không hợp lệ.")

    # The identity always comes from the matched row, never from a display field.
    name = display_name(row["name"])
    birth = confirmed_birth(row)
    result = {key: record.get(key, "") for key in FIELDS}
    for value in (name, *result.values(), *detail.values()):
        if not isinstance(value, str) or len(value) > 2000 or "\0" in value or LINK.search(value):
            raise ValueError("Nội dung hiển thị không hợp lệ.")
    for value in (result["date"], result["endDate"], detail["startDate"], detail["toDate"]):
        if value:
            if not re.fullmatch(r"[0-9]{2}/[0-9]{2}/[0-9]{4}", value):
                raise ValueError("Định dạng ngày không hợp lệ.")
            datetime.strptime(value, "%d/%m/%Y")
    result["detail"] = {
        "name": name,
        "dob": birth.strftime("%d/%m/%Y") if birth else "",
        **{key: detail[key] for key in DETAIL_FIELDS},
    }
    return result


def select_records(source_rows, refs, ticket, expected):
    """The primary row must match the submitted details. Never infer extra rows."""
    wanted = set(refs)
    if len(wanted) != len(refs) or not wanted or any(
        not re.fullmatch(r"[0-9]+-[0-9]+", ref) for ref in refs
    ):
        raise ValueError("Mã dòng phải có dạng 3-123 và không được lặp.")
    found = {}
    identity = None
    for row in source_rows:
        ref = row["ref"]
        if ref not in wanted:
            continue
        if ref == refs[0] and not matches(ticket, row, expected):
            raise ValueError("Dòng đầu không khớp yêu cầu.")
        birth = confirmed_birth(row)
        person = normalize(row["name"]), birth
        if ref in found or (identity and identity != person) or (not birth and len(refs) > 1):
            raise ValueError("Kiểm tra lại mã dòng, họ tên và ngày sinh.")
        identity = person
        found[ref] = display_record(row)
    if found.keys() != wanted:
        raise ValueError("Không tìm thấy đủ các dòng đã chọn.")
    return [found[ref] for ref in refs]


def initialize(db):
    with transaction(db, create=True) as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS tickets (
                id TEXT PRIMARY KEY, secret_hash BLOB NOT NULL,
                expected BLOB NOT NULL, expires INTEGER NOT NULL, payload TEXT
            );
            CREATE INDEX IF NOT EXISTS expiration ON tickets(expires);
            CREATE TABLE IF NOT EXISTS attempts (
                client BLOB PRIMARY KEY, until INTEGER NOT NULL, count INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ttl ON attempts(until);
        """)


@contextmanager
def transaction(db, *, create=False):
    conn = sqlite3.connect(db)
    try:
        conn.execute("PRAGMA secure_delete=ON")
        with conn:
            # A second request cannot consume the same ticket while the first is reading it.
            conn.execute("BEGIN IMMEDIATE")
            if not create:
                now = int(time.time())
                conn.execute("DELETE FROM tickets WHERE expires <= ?", (now,))
                conn.execute("DELETE FROM attempts WHERE until <= ?", (now,))
            yield conn
    finally:
        conn.close()


def pending(db, ticket):
    with transaction(db) as conn:
        row = conn.execute("SELECT expected FROM tickets WHERE id=? AND payload IS NULL",
                           (ticket,)).fetchone()
    if not row:
        raise ValueError("Không có yêu cầu đang chờ.")
    return row[0]


def inspect_matches(source, ticket, expected, *, include_review=False):
    """Read once so the inspection code and any approval refer to the very same rows."""
    exact, ambiguous = [], []
    seen = set()
    birth_keys = {expected}
    for row in rows(source):
        if row["ref"] in seen:
            raise ValueError("Mã dòng bị trùng.")
        seen.add(row["ref"])
        if matches(ticket, row, expected):
            exact.append(row)
            # A number-based request can also flag related ambiguous dates for review.
            if include_review and row["dob"] and not row.get("dob_candidates"):
                birth_keys.add(fingerprint(ticket, row, BY_BIRTH))
        elif include_review and row.get("dob_candidates"):
            ambiguous.append(row)
    review = [
        row["ref"] for row in ambiguous
        if any(fingerprint(ticket, {"name": row["name"], "dob": dob}, BY_BIRTH) in birth_keys
               for dob in row["dob_candidates"])
    ]
    digest = None
    if exact and all(row.get("dob") and not row.get("dob_candidates")
                     and fingerprint(ticket, row, BY_BIRTH) == expected for row in exact):
        snapshot = json.dumps([ticket, exact], sort_keys=True, separators=(",", ":"))
        digest = hashlib.sha256(snapshot.encode()).hexdigest()
    return exact, review, digest


def find(db, source, ticket, *, include_review=False):
    exact, review, _ = inspect_matches(source, ticket, pending(db, ticket), include_review=include_review)
    refs = [row["ref"] for row in exact]
    return (refs, review) if include_review else refs


def approve(db, source, ticket, refs=None, *, all_exact=None):
    if (refs is None) == (all_exact is None):
        raise ValueError("Chọn từng dòng hoặc toàn bộ kết quả đã đối chiếu.")
    expected = pending(db, ticket)
    if all_exact is not None:
        selected, _, digest = inspect_matches(source, ticket, expected)
        if not digest or all_exact != digest:
            raise ValueError("Không thể duyệt toàn bộ. Hãy kiểm tra lại bằng lệnh find.")
        refs = [row["ref"] for row in selected]
    else:
        selected = rows(source)
    records = select_records(selected, refs, ticket, expected)
    payload = json.dumps({"records": records}, ensure_ascii=False)
    with transaction(db) as conn:
        updated = conn.execute("""
            UPDATE tickets SET payload=?, expires=MIN(expires, ?)
            WHERE id=? AND expected=? AND payload IS NULL
        """, (payload, int(time.time()) + APPROVED_TTL, ticket, expected))
        if not updated.rowcount:
            raise ValueError("Yêu cầu đã hết hạn hoặc đã được xử lý.")


def revoke(db, ticket):
    with transaction(db) as conn:
        if ticket is None:
            return conn.execute("DELETE FROM tickets").rowcount
        return conn.execute("DELETE FROM tickets WHERE id = ?", (ticket,)).rowcount


def request_ticket(conn, data, demo):
    fields = BY_NUMBER if data.keys() == set(BY_NUMBER) else BY_BIRTH
    if data.keys() != set(fields):
        raise ValueError
    ticket, secret = secrets.token_hex(6).upper(), secrets.token_urlsafe(32)
    expected = fingerprint(ticket, data, fields)
    payload = None
    if demo:
        for person, records in ((DEMO_INPUT, DEMO_RECORDS), (SECOND_DEMO_INPUT, SECOND_DEMO_RECORDS)):
            if matches(ticket, person, expected):
                payload = json.dumps({"records": [
                    display_record(dict(person, record=item, detail=DEMO_DETAILS[item["number"]]))
                    for item in records
                ]})
                break
    ttl = APPROVED_TTL if payload else REQUEST_TTL
    conn.execute("INSERT INTO tickets VALUES (?, ?, ?, ?, ?)",
                 (ticket, hashlib.sha256(secret.encode()).digest(), expected,
                  int(time.time()) + ttl, payload))
    return 200, json.dumps({"ticket": ticket, "secret": secret}).encode()


def lookup(conn, data):
    if data.keys() != {"ticket", "secret"}:
        raise ValueError
    ticket, secret = data["ticket"], data["secret"]
    if not (isinstance(ticket, str) and isinstance(secret, str)):
        raise ValueError
    row = conn.execute("SELECT payload FROM tickets WHERE id=? AND secret_hash=? AND expires>?",
                       (ticket, hashlib.sha256(secret.encode()).digest(), int(time.time()))).fetchone()
    if not row:
        raise ValueError
    if row[0] is None:
        return 202, b'{"status":"pending"}'
    conn.execute("DELETE FROM tickets WHERE id=?", (ticket,))
    return 200, row[0].encode()


def process(db, path, client, raw, demo):
    client_id = hashlib.sha256(path.encode() + ip_address(client).packed).digest()
    with transaction(db) as conn:
        conn.execute("""INSERT INTO attempts VALUES (?, ?, 1)
                        ON CONFLICT(client) DO UPDATE SET count=count+1""",
                     (client_id, int(time.time()) + WINDOW))
        attempts = conn.execute("SELECT count FROM attempts WHERE client=?", (client_id,)).fetchone()[0]
        if attempts > LIMITS[path]:
            return 429, b'{"error":"rate_limit"}'
        try:
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError
            if path == "/api/request":
                return request_ticket(conn, data, demo)
            return lookup(conn, data)
        except (ValueError, RecursionError):
            return 403, b'{"error":"denied"}'


def https_origin(value):
    if not re.fullmatch(r"https://[a-z0-9][a-z0-9.-]*(?::[0-9]{1,5})?", value):
        raise ValueError("Cần địa chỉ dạng https://ten-mien, không kèm đường dẫn.")
    if urlsplit(value).port == 0:
        raise ValueError("Cổng không hợp lệ.")
    return value


def application(db, origin, pages=None, *, demo=False):
    if demo:
        if not re.fullmatch(r"http://127\.0\.0\.1:[0-9]+", origin) or pages:
            raise ValueError("Bản thử chỉ chạy trên 127.0.0.1.")
    else:
        https_origin(origin)
    ancestor = https_origin(pages) if pages else "'none'"
    url = urlsplit(origin)
    headers = [
        ("Cache-Control", "no-store"),
        ("Content-Security-Policy",
         "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
         "font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; "
         f"frame-ancestors {ancestor}"),
        ("Referrer-Policy", "no-referrer"),
        ("X-Content-Type-Options", "nosniff"),
        ("X-Robots-Tag", "noindex, nofollow"),
        ("Permissions-Policy", "camera=(), microphone=(), geolocation=()"),
    ]
    if not demo:
        headers.append(("Strict-Transport-Security", "max-age=31536000"))
    if not pages:
        headers.append(("X-Frame-Options", "DENY"))

    def handle(env, start_response):
        def respond(status, body=b"{}", mime="application/json"):
            extra = [("Content-Type", mime), ("Content-Length", str(len(body)))]
            if status == 429:
                extra.append(("Retry-After", str(WINDOW)))
            start_response(f"{status} {HTTPStatus(status).phrase}", headers + extra)
            return [body]

        if (env.get("HTTP_HOST") != url.netloc or env.get("wsgi.url_scheme") != url.scheme
                or env.get("QUERY_STRING")):
            return respond(403)
        path = env.get("PATH_INFO")
        method = env.get("REQUEST_METHOD")
        if path in FILES and method == "GET":
            filename, mime = FILES[path]
            try:
                data = (FRONTEND / filename).read_bytes()
            except OSError:
                return respond(404)
            if path == "/" and demo:
                data = data.replace(b'<meta name="demo" content="false">',
                                    b'<meta name="demo" content="true">')
            return respond(200, data, mime)
        if path not in LIMITS:
            return respond(404)
        if method != "POST":
            return respond(405)
        if env.get("HTTP_ORIGIN") != origin:
            return respond(403)
        if env.get("CONTENT_TYPE", "").partition(";")[0].strip().lower() != "application/json":
            return respond(415)
        length = env.get("CONTENT_LENGTH") or ""
        if not re.fullmatch(r"[0-9]{1,4}", length) or not 1 <= int(length) <= 2048:
            return respond(413)
        try:
            raw = env["wsgi.input"].read(int(length))
            return respond(*process(db, path, env.get("REMOTE_ADDR", ""), raw, demo))
        except (sqlite3.Error, ValueError, OSError):
            return respond(503)

    return handle


def run_demo(port):
    from wsgiref.simple_server import WSGIRequestHandler, make_server

    class SilentHandler(WSGIRequestHandler):
        def log_message(self, *args):
            pass

    with tempfile.TemporaryDirectory() as directory:
        db = Path(directory) / "demo.db"
        initialize(db)
        origin = f"http://127.0.0.1:{port}"
        app = application(db, origin, demo=True)
        with make_server("127.0.0.1", port, app, handler_class=SilentHandler) as server:
            print(origin, flush=True)
            server.serve_forever()


def main():
    os.umask(0o077)
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    demo = commands.add_parser("demo")
    serve = commands.add_parser("serve")
    grant = commands.add_parser("approve")
    inspect = commands.add_parser("find")
    invalidate = commands.add_parser("revoke")
    for command in (serve, grant, inspect, invalidate):
        command.add_argument("--db", type=Path, required=True)
    for command in (demo, serve):
        command.add_argument("--port", type=int, default=8000)
    serve.add_argument("--origin", required=True, type=https_origin)
    serve.add_argument("--pages", type=https_origin)
    for command in (inspect, grant):
        command.add_argument("--input", type=Path, required=True)
        command.add_argument("--ticket", type=str.upper, required=True)
    selection = grant.add_mutually_exclusive_group(required=True)
    selection.add_argument("--refs", nargs="+")
    selection.add_argument("--all-exact", metavar="DIGEST",
                           help="Mã đối chiếu toàn bộ dòng khớp họ tên và ngày sinh từ lệnh find.")
    grant.add_argument("--verified", action="store_true", required=True,
                       help="Đã xác minh danh tính người nhận và quyền xem từng dòng.")
    target = invalidate.add_mutually_exclusive_group(required=True)
    target.add_argument("--ticket", type=str.upper)
    target.add_argument("--all", action="store_true")
    args = parser.parse_args()
    try:
        if args.command == "demo":
            run_demo(args.port)
        elif args.command == "find":
            exact, review, digest = inspect_matches(
                args.input, args.ticket, pending(args.db, args.ticket), include_review=True
            )
            refs = [row["ref"] for row in exact]
            print("Dòng khớp chính xác  " + (" ".join(refs) if refs else "Không có."))
            if review:
                print("Cần đối chiếu ngày/tháng, chưa được gộp  " + " ".join(review))
            if digest:
                print("Mã đối chiếu toàn bộ  " + digest)
        elif args.command == "approve":
            approve(args.db, args.input, args.ticket, args.refs, all_exact=args.all_exact)
            print("Đã duyệt. Người yêu cầu có tối đa 5 phút để xem một lần.")
        elif args.command == "revoke":
            print(f"Số yêu cầu đã thu hồi  {revoke(args.db, args.ticket)}")
        else:
            from waitress import serve as run_server
            initialize(args.db)
            run_server(application(args.db, args.origin, args.pages),
                       host="127.0.0.1", port=args.port, max_request_body_size=2048,
                       trusted_proxy="127.0.0.1", trusted_proxy_count=1,
                       trusted_proxy_headers={"x-forwarded-for", "x-forwarded-proto"},
                       clear_untrusted_proxy_headers=True, expose_tracebacks=False)
    except (ValueError, OSError, sqlite3.Error, KeyError, TypeError):
        parser.error("Kiểm tra đường dẫn, tệp riêng, mã dòng, họ tên, ngày sinh và tham số.")


if __name__ == "__main__":
    main()
