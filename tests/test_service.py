"""Exercise the private approval boundary using synthetic records only."""

from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import unittest
from unittest.mock import patch

from server import service


ORIGIN = "https://portal.example.org"
PAGES = "https://training.github.io"
BY_NUMBER = {key: service.DEMO_INPUT[key] for key in service.BY_NUMBER}
BY_BIRTH = {key: service.DEMO_INPUT[key] for key in service.BY_BIRTH}
DETAIL_KEYS = {"organization", "instructor", "startDate", "duration", "format", "topic", "toDate"}


def expected_record(item, dob="03/04/1990"):
    details = dict(service.DEMO_DETAILS[item["number"]], name="Nguyễn Minh An", dob=dob)
    return dict(item, detail=details)


class TestService(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = Path(temp.name) / "test.db"
        self.source = Path(temp.name) / "test.jsonl"
        base = dict(service.DEMO_INPUT, ref="3-7", record=service.DEMO_RECORDS[0],
                    detail=service.DEMO_DETAILS["0123"])
        self.rows = [
            base,
            dict(base, ref="4-11", group="certificate", number="5", record=service.DEMO_RECORDS[1],
                 detail=service.DEMO_DETAILS["002-DEMO"]),
            dict(base, ref="3-8", dob="1990-04-04"),
            dict(base, ref="3-9", name="Nguyễn Minh Anh"),
            dict(base, ref="7-13", group="teacher", number="1", dob=""),
        ]
        self.write_rows()
        service.initialize(self.db)
        self.app = service.application(self.db, ORIGIN, PAGES)

    def write_rows(self):
        self.source.write_text("\n".join(json.dumps(row) for row in self.rows), encoding="utf-8")

    def call(self, path, data, **changes):
        body = json.dumps(data).encode()
        env = {
            "REMOTE_ADDR": "192.0.2.55", "wsgi.url_scheme": "https",
            "HTTP_HOST": "portal.example.org", "HTTP_ORIGIN": ORIGIN,
            "PATH_INFO": path, "REQUEST_METHOD": "POST", "CONTENT_TYPE": "application/json",
            "CONTENT_LENGTH": str(len(body)), "wsgi.input": BytesIO(body),
        }
        env.update(changes)
        response = {}

        def start(status, headers):
            response.update(status=int(status[:3]), headers=dict(headers))

        raw = b"".join(self.app(env, start))
        self.assertEqual(response["headers"]["Cache-Control"], "no-store")
        self.assertNotIn("Access-Control-Allow-Origin", response["headers"])
        self.assertIn(f"frame-ancestors {PAGES}", response["headers"]["Content-Security-Policy"])
        return response["status"], json.loads(raw)

    def request(self, data):
        status, credentials = self.call("/api/request", data)
        self.assertEqual(status, 200)
        self.assertEqual(credentials.keys(), {"ticket", "secret"})
        self.assertRegex(credentials["ticket"], r"^[A-F0-9]{12}$")
        self.assertEqual(len(credentials["secret"]), 43)
        return credentials

    def admin(self, command, ticket, *args):
        return subprocess.run(
            [sys.executable, "-m", "server.service", command, "--db", str(self.db),
             "--input", str(self.source), "--ticket", ticket, *args],
            cwd=service.FRONTEND.parent, capture_output=True, encoding="utf-8",
        )

    def test_no_existence_signal_and_no_auto_approval(self):
        match = self.request(dict(BY_NUMBER, name="  NGUYỄN   Minh An ", number="123"))
        miss = self.request(dict(BY_NUMBER, name="Nguyen Minh An"))
        self.assertEqual(service.find(self.db, self.source, match["ticket"]), ["3-7", "3-8"])
        self.assertEqual(service.find(self.db, self.source, miss["ticket"]), [])
        self.assertEqual(self.call("/api/lookup", match), self.call("/api/lookup", miss))
        self.assertEqual(self.call("/api/lookup", match)[0], 202)
        db = self.db.read_bytes()
        for value in [match["secret"], BY_NUMBER["name"], BY_NUMBER["name"].casefold()]:
            self.assertNotIn(value.encode(), db)
        with self.assertRaises(ValueError):
            service.approve(self.db, self.source, miss["ticket"], ["3-7"])

    def test_birth_exact_matching_and_single_use(self):
        valid = self.request(dict(BY_BIRTH, name="  NGUYỄN   Minh An "))
        ticket = valid["ticket"]
        self.assertEqual(service.find(self.db, self.source, ticket), ["3-7", "4-11"])
        for key, value in (("name", "Nguyen Minh An"), ("dob", "1990-05-03")):
            other = self.request(dict(BY_BIRTH, **{key: value}))
            self.assertEqual(service.find(self.db, self.source, other["ticket"]), [])
        for other in ("3-8", "3-9", "7-13"):
            with self.assertRaises(ValueError):
                service.approve(self.db, self.source, ticket, ["3-7", other])
        service.approve(self.db, self.source, ticket, ["4-11"])
        with self.assertRaises(ValueError):
            service.approve(self.db, self.source, ticket, ["3-7"])
        denied = self.call("/api/lookup", dict(valid, secret="invalid"))
        self.assertEqual(denied[0], 403)
        self.assertEqual(self.call("/api/lookup", valid),
                         (200, {"records": [expected_record(service.DEMO_RECORDS[1])]}))
        self.assertEqual(self.call("/api/lookup", valid), denied)

    def test_ambiguous_dates_only_for_review(self):
        ambiguous = dict(self.rows[0], ref="3-70", number="456", dob="",
                         dob_candidates=["1990-03-04", "1990-04-03"])
        self.rows.extend([ambiguous, dict(ambiguous, ref="3-71", name="Nguyễn Minh Anh")])
        self.write_rows()
        for credentials, exact in ((BY_BIRTH, ["3-7", "4-11"]), (BY_NUMBER, ["3-7", "3-8"]),
                                   (dict(BY_BIRTH, dob="1990-03-04"), [])):
            valid = self.request(credentials)
            ticket = valid["ticket"]
            self.assertEqual(service.find(self.db, self.source, ticket), exact)
            self.assertEqual(service.find(self.db, self.source, ticket, include_review=True),
                             (exact, ["3-70"]))
            with self.assertRaises(ValueError):
                service.approve(self.db, self.source, ticket, ["3-70"])
            with self.assertRaises(ValueError):
                service.approve(self.db, self.source, ticket, ["3-7", "3-70"])
            self.assertEqual(self.call("/api/lookup", valid)[0], 202)
        result = self.admin("find", ticket)
        self.assertEqual(result.returncode, 0, result.stderr)
        exact_line, review_line = result.stdout.splitlines()
        self.assertIn("Không có", exact_line)
        self.assertIn("Cần đối chiếu", review_line)
        self.assertIn("3-70", review_line)
        self.assertNotIn("3-71", review_line)
        number_request = self.request(dict(BY_NUMBER, number="456"))
        with self.assertRaises(ValueError):
            service.approve(self.db, self.source, number_request["ticket"], ["3-70", "3-7"])
        service.approve(self.db, self.source, number_request["ticket"], ["3-70"])
        status, result = self.call("/api/lookup", number_request)
        self.assertEqual(status, 200)
        self.assertEqual(result["records"][0]["detail"]["dob"], "")

    def test_all_exact_requires_operator_and_only_includes_confirmed_birth_matches(self):
        self.rows.append(dict(self.rows[0], ref="5-70", number="456", dob="",
                              dob_candidates=["1990-03-04", "1990-04-03"]))
        self.write_rows()
        valid = self.request(BY_BIRTH)
        ticket = valid["ticket"]
        result = self.admin("find", ticket)
        self.assertEqual(result.returncode, 0, result.stderr)
        exact, review, last = result.stdout.splitlines()
        self.assertTrue(exact.endswith("3-7 4-11"))
        self.assertTrue(review.endswith("5-70"))
        self.assertRegex(last, r"^Mã đối chiếu toàn bộ  [0-9a-f]{64}$")
        digest = last.split()[-1]
        for flags in ([], ["--refs", "3-7", "--verified"]):
            invalid = self.admin("approve", ticket, "--all-exact", digest, *flags)
            self.assertNotEqual(invalid.returncode, 0)
        self.assertEqual(self.call("/api/lookup", valid)[0], 202)
        approved = self.admin("approve", ticket, "--all-exact", digest, "--verified")
        self.assertEqual(approved.returncode, 0, approved.stderr)
        self.assertEqual(self.call("/api/lookup", valid),
                         (200, {"records": [expected_record(r) for r in service.DEMO_RECORDS[:2]]}))

    def test_all_exact_bound_to_ticket_membership_and_content(self):
        valid = self.request(BY_BIRTH)
        ticket = valid["ticket"]
        digest = self.admin("find", ticket).stdout.split()[-1]
        for request in (BY_BIRTH, BY_NUMBER, dict(BY_BIRTH, dob="1980-01-01")):
            other = self.request(request)
            if request != BY_BIRTH:
                self.assertNotIn("Mã đối chiếu", self.admin("find", other["ticket"]).stdout)
            with self.assertRaises(ValueError):
                service.approve(self.db, self.source, other["ticket"], all_exact=digest)
        original = self.rows.copy()
        changed = dict(self.rows[0], record=dict(self.rows[0]["record"], title="Khóa khác"))
        changed_detail = dict(self.rows[0], detail=dict(self.rows[0]["detail"], topic="Chủ đề khác"))
        for dataset in ([changed, *original[1:]], [changed_detail, *original[1:]], original[1:],
                        [*original, dict(original[0], ref="6-33")],
                        [*original, dict(original[0], dob="1980-01-01")]):
            self.rows = dataset
            self.write_rows()
            with self.assertRaises(ValueError):
                service.approve(self.db, self.source, ticket, all_exact=digest)
            self.assertEqual(self.call("/api/lookup", valid)[0], 202)
        self.rows = original
        self.write_rows()
        with self.assertRaises(ValueError):
            service.approve(self.db, self.source, ticket, all_exact="0" * 64)
        service.approve(self.db, self.source, ticket, all_exact=digest)
        self.assertEqual(service.revoke(self.db, ticket), 1)
        self.assertEqual(self.call("/api/lookup", valid)[0], 403)

    def test_legacy_records_and_strict_display_fields(self):
        valid = self.request(BY_BIRTH)
        original = self.rows[0]["record"]
        legacy = {key: original[key] for key in service.LEGACY_FIELDS}
        for extra in ({"periods": "4 tiết"}, {"endDate": "11/08/2026"}, {"dob": "1990-04-03"}):
            self.rows[0]["record"] = dict(legacy, **extra)
            self.write_rows()
            with self.assertRaises(ValueError):
                service.approve(self.db, self.source, valid["ticket"], ["3-7"])
        self.rows[0]["record"] = legacy
        del self.rows[0]["detail"]
        self.write_rows()
        service.approve(self.db, self.source, valid["ticket"], ["3-7"])
        detail = dict.fromkeys(DETAIL_KEYS, "")
        detail.update(name="Nguyễn Minh An", dob="03/04/1990")
        expected = dict(legacy, periods="", endDate="", detail=detail)
        self.assertEqual(self.call("/api/lookup", valid), (200, {"records": [expected]}))

    def test_only_approved_details_with_identity_from_the_selected_row(self):
        selected = self.rows[0]
        selected.update(phone="private", address="private", link="https://example.org/private")
        self.rows[2]["detail"] = dict(selected["detail"], organization="Đơn vị khác")
        self.write_rows()
        first = self.request(BY_BIRTH)
        second = self.request(dict(BY_BIRTH, dob="1990-04-04"))
        service.approve(self.db, self.source, first["ticket"], ["3-7"])
        service.approve(self.db, self.source, second["ticket"], ["3-8"])
        self.assertEqual(self.call("/api/lookup", dict(first, secret=second["secret"]))[0], 403)
        status, payload = self.call("/api/lookup", first)
        self.assertEqual(status, 200)
        self.assertEqual(payload, {"records": [expected_record(selected["record"])]})
        self.assertEqual(payload["records"][0]["detail"].keys(), DETAIL_KEYS | {"name", "dob"})
        status, payload = self.call("/api/lookup", second)
        self.assertEqual(status, 200)
        self.assertEqual(payload["records"][0]["detail"]["dob"], "04/04/1990")
        self.assertEqual(payload["records"][0]["detail"]["organization"], "Đơn vị khác")

    def test_display_record_rejects_unknown_fields_untrusted_links_and_invalid_dates(self):
        base = self.rows[0]
        for changes in (
            {"name": "Tên khác"}, {"dob": "1980-01-01"}, {"phone": "private"},
            {"link": "https://example.org"}, {"topic": "Xem https://example.org"},
            {"organization": "www.example.org"}, {"instructor": "private@example.org"},
            {"startDate": "2026-04-01"}, {"toDate": "31/02/2026"}, {"duration": 7},
        ):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                service.display_record(dict(base, detail=dict(base["detail"], **changes)))
        for changes in ({"title": "https://example.org"}, {"detail": base["detail"]}):
            with self.assertRaises(ValueError):
                service.display_record(dict(base, record=dict(base["record"], **changes)))
        with self.assertRaises(ValueError):
            service.display_record(dict(base, dob="03/04/1990"))

    def test_explicit_refs_and_concurrent_reads(self):
        valid = self.request(BY_NUMBER)
        ticket = valid["ticket"]
        for refs in ([], ["4-11", "3-7"], ["3-7", "3-8"], ["3-7", "3-9"],
                     ["3-7", "7-13"], ["3-7", "3-7"], ["3-7", "9-10"]):
            with self.subTest(refs=refs), self.assertRaises(ValueError):
                service.approve(self.db, self.source, ticket, refs)
        service.approve(self.db, self.source, ticket, ["3-7", "4-11"])
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda _: self.call("/api/lookup", valid), range(2)))
        self.assertEqual(sorted(code for code, _ in responses), [200, 403])
        self.assertIn((200, {"records": [expected_record(r) for r in service.DEMO_RECORDS[:2]]}), responses)

    def test_missing_date_never_combined(self):
        valid = self.request(dict(BY_NUMBER, group="teacher", number="01"))
        with self.assertRaises(ValueError):
            service.approve(self.db, self.source, valid["ticket"], ["7-13", "3-7"])
        service.approve(self.db, self.source, valid["ticket"], ["7-13"])
        self.assertEqual(self.call("/api/lookup", valid)[0], 200)

    def test_unapproved_field_and_duplicate_ref(self):
        valid = self.request(BY_NUMBER)
        self.rows.append(self.rows[0])
        self.write_rows()
        with self.assertRaises(ValueError):
            service.approve(self.db, self.source, valid["ticket"], ["3-7"])
        self.rows.pop()
        self.rows[0]["record"] = dict(self.rows[0]["record"], phone="private")
        self.write_rows()
        with self.assertRaises(ValueError):
            service.approve(self.db, self.source, valid["ticket"], ["3-7"])

    def test_expiry_revocation_and_secret_binding(self):
        one, two, three, four = [self.request(BY_NUMBER) for _ in range(4)]
        service.approve(self.db, self.source, one["ticket"], ["3-7"])
        self.assertEqual(self.call("/api/lookup", dict(one, secret=two["secret"]))[0], 403)
        self.assertEqual(service.revoke(self.db, two["ticket"]), 1)
        self.assertEqual(self.call("/api/lookup", two)[0], 403)
        now = time.time()
        with patch("server.service.time.time", return_value=now + service.APPROVED_TTL + 1):
            self.assertEqual(self.call("/api/lookup", one)[0], 403)
            self.assertEqual(self.call("/api/lookup", three)[0], 202)
        with patch("server.service.time.time", return_value=now + service.REQUEST_TTL + 1):
            self.assertEqual(self.call("/api/lookup", three)[0], 403)
            with self.assertRaises(ValueError):
                service.approve(self.db, self.source, four["ticket"], ["3-7"])
        self.request(BY_NUMBER)
        self.assertEqual(service.revoke(self.db, None), 1)

    def test_request_and_poll_limits_are_persistent_and_separate(self):
        valid = self.request(BY_NUMBER)
        for i in range(1, 8):
            self.request(dict(BY_NUMBER, number=str(i)))
        self.app = service.application(self.db, ORIGIN, PAGES)
        self.assertEqual(self.call("/api/request", BY_NUMBER, HTTP_X_FORWARDED_FOR="192.0.2.8")[0], 429)
        self.assertEqual(self.call("/api/request", BY_NUMBER, REMOTE_ADDR="192.0.2.8")[0], 200)
        for _ in range(30):
            self.assertEqual(self.call("/api/lookup", valid)[0], 202)
        self.assertEqual(self.call("/api/lookup", valid)[0], 429)
        with patch("server.service.time.time", return_value=time.time() + 61):
            self.request(BY_NUMBER)
            self.assertEqual(self.call("/api/lookup", valid)[0], 202)

    def test_request_boundaries(self):
        for change in (dict(HTTP_ORIGIN=PAGES), dict(HTTP_HOST="other.example.com"),
                       dict(REQUEST_METHOD="GET"), dict(QUERY_STRING="name=x"),
                       dict(CONTENT_TYPE="text/plain"), dict(CONTENT_LENGTH="4096"),
                       {"wsgi.url_scheme": "http"}):
            self.assertGreaterEqual(self.call("/api/request", BY_NUMBER, **change)[0], 400)
        for path in ("/api/approve", "/db", "/test.jsonl", "/.git/config", "/mark.svg", "/certificate.svg"):
            self.assertEqual(self.call(path, {}, REQUEST_METHOD="GET")[0], 404)
        for data in (dict(BY_NUMBER, group="other"), dict(BY_NUMBER, number="0"),
                     dict(BY_BIRTH, dob="2026-02-29"), dict(BY_BIRTH, dob=""),
                     dict(BY_NUMBER, refs=["3-7"]), {}, None):
            self.assertEqual(self.call("/api/request", data)[0], 403)
        for origin in ("http://example.org", "https://example.org/a", "https://a.org; *"):
            with self.assertRaises(ValueError):
                service.application(self.db, origin)
        with self.assertRaises(ValueError):
            service.application(self.db, ORIGIN, demo=True)

    def test_same_name_demo_users_never_overlap_or_auto_approve_in_production(self):
        self.assertEqual(service.DEMO_INPUT["name"], service.SECOND_DEMO_INPUT["name"])
        for person, records, dob in ((service.DEMO_INPUT, service.DEMO_RECORDS, "03/04/1990"),
                                     (service.SECOND_DEMO_INPUT, service.SECOND_DEMO_RECORDS, "18/09/1992")):
            for method in (service.BY_BIRTH, service.BY_NUMBER):
                fields = {key: person[key] for key in method}
                pending = self.request(fields)
                self.assertEqual(self.call("/api/lookup", pending)[0], 202)
                raw = json.dumps(fields).encode()
                _, body = service.process(self.db, "/api/request", "127.0.0.1", raw, demo=True)
                expected = [expected_record(item, dob) for item in records]
                self.assertEqual(self.call("/api/lookup", json.loads(body)), (200, {"records": expected}))


if __name__ == "__main__":
    unittest.main()
