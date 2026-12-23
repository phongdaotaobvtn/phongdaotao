"""Synthetic operator workflow. No private workbook or running server required."""

from contextlib import redirect_stderr, redirect_stdout
import csv
import io
import json
from pathlib import Path
import tempfile
import unittest

from server import reconcile, service, workbook


class ReconcileTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.source, self.csv, self.output = root / "input.jsonl", root / "review.csv", root / "new.jsonl"
        row = dict(name="Học viên mẫu", dob="", group="conference", record={"title": "Lớp mẫu"})
        self.rows = [
            dict(row, ref="3-5", number="1", dob_candidates=["1990-04-03", "1990-03-04"]),
            dict(row, ref="3-6", number="2", dob_issue="missing"),
            dict(row, ref="3-7", number="3", dob="1990-04-03"),
        ]
        workbook.export(self.rows, self.source)
        self.run_cli("--template", self.csv)
        with self.csv.open(encoding="utf-8-sig", newline="") as stream:
            self.sheet = list(csv.reader(stream))
        self.apply = ("--apply", self.csv, "--output", self.output, "--verified")

    def run_cli(self, *options, reject=False):
        log = io.StringIO()
        args = ["--input", str(self.source), *map(str, options)]
        with redirect_stdout(log), redirect_stderr(log):
            if reject:
                with self.assertRaises(SystemExit) as exc:
                    reconcile.main(args)
                self.assertEqual(exc.exception.code, 2)
            else:
                reconcile.main(args)
        self.assertNotIn(self.rows[0]["name"], log.getvalue())
        self.assertNotIn("1990-", log.getvalue())

    def save(self, *entries):
        with self.csv.open("w", encoding="utf-8-sig", newline="") as stream:
            csv.writer(stream).writerows([self.sheet[0], *entries])

    def test_template_and_partial_review_enable_exact_lookup(self):
        self.assertEqual(self.sheet[0], ["ref", "digest", "issue", "verified_dob"])
        self.assertEqual([r[0] for r in self.sheet[1:]], ["3-5", "3-6"])
        self.assertEqual(self.sheet[1][2:], ["ambiguous_swap", ""])
        self.assertEqual(self.sheet[2][2:], ["missing", ""])
        self.assertNotIn("1990-", str(self.sheet))
        self.assertNotIn(self.rows[0]["name"], str(self.sheet))
        self.assertNotIn("Lớp mẫu", str(self.sheet))
        self.sheet[1][-1] = "1990-04-03"
        self.save(*self.sheet[1:])
        before = self.source.read_bytes()
        self.run_cli(*self.apply)
        self.assertEqual(before, self.source.read_bytes())
        rows = list(service.rows(self.output))
        self.assertEqual(rows[1:], self.rows[1:])
        self.assertNotIn("dob_candidates", rows[0])
        expected = service.fingerprint("ticket", rows[2], service.BY_BIRTH)
        self.assertTrue(service.matches("ticket", rows[0], expected))
        self.assertFalse(service.matches("ticket", rows[1], expected))
        self.run_cli(*self.apply, reject=True)  # Never overwrite the new file.

    def test_require_confirmation_and_fail_closed_on_invalid_edits(self):
        _, first, second = self.sheet
        self.run_cli(*self.apply, reject=True)  # Entirely blank template.
        first[-1] = "1990-03-04"
        self.save(first)
        self.run_cli(*self.apply, reject=True)  # Removed row.
        self.save(first, second)
        self.run_cli(*self.apply[:-1], reject=True)
        for value in ("1990", "03/04/1990", "1990-02-29", "1800-01-01", "2099-01-01"):
            self.save(first, [*second[:-1], value])
            self.run_cli(*self.apply, reject=True)
        for bad in (["3-7", *first[1:]], [*first[:-1], "1990-03-05"],
                    [first[0], "0" * 64, *first[2:]], [*first[:2], "invalid", first[-1]]):
            self.save(bad, second)
            self.run_cli(*self.apply, reject=True)
        self.save(first, first, second)
        self.run_cli(*self.apply, reject=True)
        self.assertFalse(self.output.exists())

    def test_reject_changed_rows_duplicate_source_refs_and_git_destinations(self):
        self.sheet[1][-1] = "1990-04-03"
        self.save(*self.sheet[1:])
        self.rows[0]["record"] = {"title": "Đã thay đổi"}
        self.source.write_text("".join(json.dumps(r) + "\n" for r in self.rows), encoding="utf-8")
        self.run_cli(*self.apply, reject=True)
        (self.source.parent / ".git").mkdir()
        self.run_cli("--template", self.csv.with_name("public.csv"), reject=True)
        with self.source.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(self.rows[0]) + "\n")
        with self.assertRaises(ValueError):
            reconcile.load(self.source)
        self.assertFalse(self.output.exists())
