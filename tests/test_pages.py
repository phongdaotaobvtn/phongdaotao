"""Check exactly what goes into the public Pages artifact."""
from contextlib import redirect_stdout
from io import StringIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from scripts import build_pages


class PublicFiles(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()

    def build(self, value):
        with (patch.object(build_pages, "OUTPUT", self.root),
              patch.dict(os.environ, CME_ORIGIN=value),
              redirect_stdout(StringIO())):
            build_pages.main()
        return {file.name: (file.read_bytes() if file.suffix == ".png" else file.read_text(encoding="utf-8"))
                for file in self.root.iterdir()}

    def test_demo_and_isolated_live_site(self):
        demo = self.build("")
        self.assertEqual(set(demo), {"app.js", "style.css", "index.html", "logo-bvtn.png"})
        self.assertTrue(demo["logo-bvtn.png"].startswith(b"\x89PNG\r\n\x1a\n"))
        self.assertIn('name="demo" content="static"', demo["index.html"])
        self.assertIn("default-src 'none'", demo["index.html"])
        live = self.build("https://portal.example.org/")
        self.assertEqual(set(live), {"index.html"})
        page = live["index.html"]
        self.assertIn('src="https://portal.example.org/"', page)
        self.assertIn("frame-src https://portal.example.org", page)
        self.assertNotIn("<script", page)
        self.assertNotIn("<input", page)
        self.assertNotIn("docs.google.com", page)

    def test_no_unexpected_file_published(self):
        extra = self.root / "book.xlsx"
        extra.write_bytes(b"synthetic")
        with self.assertRaises(SystemExit):
            self.build("")
        self.assertEqual(extra.read_bytes(), b"synthetic")

    def test_reject_invalid_hosts(self):
        for origin in ("http://example.org", "https://localhost", "https://user.github.io",
                       "https://cme.example.org/test", "https://example.org?name=1",
                       'https://example.org"><script>', 'https://example.org:99999'):
            with self.subTest(origin=origin), self.assertRaises(SystemExit):
                self.build(origin)
