"""Check exactly what goes into the public Pages artifact."""
from contextlib import redirect_stdout
from io import StringIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from scripts import apps_script, build_pages


class PublicFiles(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()

    def build(self, value, webapp="", *, production=False):
        with (patch.object(build_pages, "OUTPUT", self.root),
              patch.dict(os.environ, CME_ORIGIN=value, CME_WEBAPP_URL=webapp),
              redirect_stdout(StringIO())):
            build_pages.main(production=production)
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

    def test_apps_script_landing_has_local_entry_and_no_backend_submission(self):
        url = "https://script.google.com/macros/s/" + "A" * 75 + "/exec"
        demo = self.build("")
        self.assertIn("recordDetail", demo["index.html"])
        page = self.build("", url)
        self.assertEqual(set(page), {"index.html", "logo-bvtn.png"})
        self.assertIn(f'data-url="{url}"', page["index.html"])
        self.assertIn('rel="preconnect" href="https://script.google.com"', page["index.html"])
        self.assertNotIn('Đang tải trang tra cứu…', page["index.html"])
        self.assertIn('id="name"', page["index.html"])
        self.assertIn('id="dob"', page["index.html"])
        self.assertEqual(page["index.html"].count('<input '), 2)
        self.assertIn("form-action 'none'", page["index.html"])
        self.assertIn("new MessageChannel()", page["index.html"])
        self.assertNotIn('#detailBody', page["index.html"])
        self.assertLess(len(page["index.html"].encode()), 22000)
        self.assertNotIn('<script src=', page["index.html"])
        self.assertNotIn('rel="stylesheet"', page["index.html"])
        for tag in ('script', 'style'):
            content = page["index.html"].split(f'<{tag}>')[1].split(f'</{tag}>')[0]
            self.assertIn(f"{tag}-src '{build_pages.csp_hash(content)}'", page["index.html"])
        self.assertNotIn("unsafe-inline", page["index.html"])
        self.assertIn('frame-src https://script.google.com', page["index.html"])
        for marker in ('id="code"', "Nguyễn Minh An", 'id="records"', "drive.google.com", "Mở trang tra cứu",
                       "localStorage", "sessionStorage", "fetch(", "XMLHttpRequest"):
            self.assertNotIn(marker, page["index.html"])
        for invalid in (url+"?name=test", url+"/", url.replace("/exec", "/dev"),
                        url.replace("script.google.com", "example.org")):
            with self.assertRaises(SystemExit):
                self.build("", invalid)
        with self.assertRaises(SystemExit):
            self.build("https://example.org", url)
        bundle = apps_script.bundle()
        self.assertIn("const mode = 'apps'", bundle)
        self.assertIn("function portalHtml_(direct)", bundle)
        self.assertNotIn("/spreadsheets/d/", bundle)
        self.assertNotIn("Nguyễn Minh An", bundle)

    def test_production_uses_configured_public_app_only(self):
        app = (build_pages.ROOT / "deploy" / "webapp.txt").read_text().strip()
        page = self.build("", production=True)
        self.assertEqual(set(page), {"index.html", "logo-bvtn.png"})
        html = page["index.html"]
        self.assertEqual(html.count(f'data-url="{app}"'), 1)
        for marker in ('id="code"', "docs.google.com", "drive.google.com", 'name="demo"', 'src="app.js"'):
            self.assertNotIn(marker, html)
        override = "https://script.google.com/macros/s/" + "X" * 68 + "/exec"
        self.assertIn(override, self.build("", override, production=True)["index.html"])
        self.assertNotIn(app, self.build("https://portal.example.org", production=True)["index.html"])

    def test_reject_invalid_hosts(self):
        for origin in ("http://example.org", "https://localhost", "https://user.github.io",
                       "https://cme.example.org/test", "https://example.org?name=1",
                       'https://example.org"><script>', 'https://example.org:99999'):
            with self.subTest(origin=origin), self.assertRaises(SystemExit):
                self.build(origin)
