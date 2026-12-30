"""Build only the public files for GitHub Pages, without accessing the database."""

import argparse
import base64
import hashlib
import os
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / ".local" / "pages"
DEMO_FILES = ("index.html", "app.js", "logo-bvtn.png", "style.css")
PREVIOUS_ASSETS = ("mark.svg", "certificate.svg", "CME.gs.txt", "portal.js")


def demo_files():
    files = {}
    for name in DEMO_FILES:
        path = ROOT / "frontend" / name
        if path.resolve() != path or not path.is_file() or path.stat().st_nlink != 1:
            raise SystemExit(f"Tệp giao diện bị thiếu hoặc là liên kết: {name}")
        files[name] = path.read_bytes()

    marker = b'<meta name="demo" content="false">'
    if files["index.html"].count(marker) != 1:
        raise SystemExit("Không xác định được chế độ dùng thử trong index.html.")
    # The local demo cannot submit forms or contact the lookup API.
    files["index.html"] = files["index.html"].replace(
        marker,
        b'<meta name="demo" content="static">\n  '
        b'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
        b'script-src \'self\'; style-src \'self\'; img-src \'self\'; '
        b'base-uri \'none\'; form-action \'none\'">',
    )
    return files


def csp_hash(text):
    return "sha256-" + base64.b64encode(hashlib.sha256(text.encode()).digest()).decode()


def embed_page(value):
    # Only a DNS host and an optional non-default HTTPS port. Keep the service
    # on a different origin from the GitHub Pages document.
    match = re.fullmatch(r"https://([a-z0-9.-]{1,253})(?::([1-9][0-9]{0,4}))?/?", value)
    if not match:
        raise SystemExit("CME_ORIGIN phải có dạng https://cme.example.org")
    host, port = match.groups()
    labels = host.split(".")
    if (len(labels) < 2 or not re.fullmatch(r"[a-z]{2,63}", labels[-1])
            or host.endswith((".github.io", ".local", ".localhost"))
            or not all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
                       for label in labels[:-1])):
        raise SystemExit("CME_ORIGIN cần tên miền HTTPS riêng của máy chủ tra cứu.")
    if port and (port == "443" or int(port) > 65535):
        raise SystemExit("Hãy bỏ cổng mặc định 443 hoặc dùng cổng HTTPS hợp lệ.")
    origin = value.removesuffix("/")
    style = "html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0}"
    return f"""<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; style-src '{csp_hash(style)}'; frame-src {origin}">
  <title>Tra cứu hồ sơ CME · Phòng Đào tạo</title>
  <style>{style}</style>
</head>
<body>
  <iframe src="{origin}/" title="Tra cứu hồ sơ CME" referrerpolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms"></iframe>
</body>
</html>
""".encode("utf-8")


def launch_page(url):
    if not re.fullmatch(r"https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,200}/exec", url):
        raise SystemExit("CME_WEBAPP_URL phải là địa chỉ triển khai Google Apps Script kết thúc bằng /exec.")
    files = demo_files()
    page = files.pop("index.html").decode()
    shared = re.findall(r'// entry:start(.*?)// entry:end', files.pop("app.js").decode(), re.S)
    bridge = ROOT / "frontend" / "portal.js"
    if bridge.resolve() != bridge or not bridge.is_file() or bridge.stat().st_nlink != 1:
        raise SystemExit("Tệp portal.js không hợp lệ.")
    # Start the Google frame without waiting for a second request for JS or CSS.
    # Browsers normalize CRLF before verifying inline CSP hashes.
    script = bridge.read_text(encoding="utf-8")
    marker = "// Shared entry form code is inserted here at build time."
    if len(shared) != 5 or script.count(marker) != 1:
        raise SystemExit("Thiếu mã biểu mẫu tra cứu.")
    script = script.replace(marker, "\n".join(shared)).replace("\r\n", "\n")
    style = files.pop("style.css").decode().replace("\r\n", "\n")
    # Reuse the real form and its guides. Results and code entry stay in Google.
    style = re.sub(r"/\* lookup only \*/.*?/\* end lookup \*/", "", style, flags=re.S)
    page = re.sub(r'<symbol id="i-(?:cert|down|sort|back)".*?</symbol>', "", page, flags=re.S)
    if "</script" in script.lower() or "</style" in style.lower():
        raise SystemExit("Nội dung giao diện không hợp lệ.")
    page = page.replace('<meta name="demo" content="static">', '')
    page = page.replace("default-src 'none';", "default-src 'none'; frame-src https://script.google.com https://script.googleusercontent.com;")
    page = page.replace("script-src 'self'; style-src 'self';",
                        f"script-src '{csp_hash(script)}'; style-src '{csp_hash(style)}';")
    page = page.replace('<script defer src="app.js"></script>', '')
    page = page.replace('<link rel="stylesheet" href="style.css">',
                        '<link rel="preconnect" href="https://script.google.com">\n'
                        f'  <style>{style}</style>')
    page = page.replace('<main>', '<main id="opening" hidden>')
    page = re.sub(r'<fieldset id="(?:document|access)".*?</fieldset>', '', page, flags=re.S)
    page = re.sub(r'<button [^>]*id="(?:serial|personal)".*?</button>', '', page)
    page = re.sub(r'<section id="demo".*?(?=<p class="note">)', '', page, flags=re.S)
    page = re.sub(r'<section id="results".*?(?=<footer>)', '', page, flags=re.S)
    page = re.sub(r'<dialog id="recordDetail".*?</dialog>', '', page, flags=re.S)
    page = re.sub(r'<p id="(?:serialGuide|demoGuide)".*?</p>', '', page)
    page = page.replace('</form>', """
      <div id="connect" hidden>
        <p role="alert" class="note">Chưa kết nối được với Google. Nếu đã đăng nhập, hãy thử lại.</p>
        <a class="primary launch" id="login" rel="noopener noreferrer" target="_blank" href="https://accounts.google.com/">Đăng nhập Google</a>
        <button type="button" id="retry" class="link alternative">Thử lại</button>
      </div>
    </form>""")
    page = page.split('</body>')[0] + f"""
<noscript>Vui lòng bật JavaScript để tra cứu.</noscript>
<iframe id="portal" title="Tra cứu hồ sơ CME" data-url="{url}" referrerpolicy="no-referrer"
        fetchpriority="high" sandbox="allow-scripts allow-same-origin allow-forms" hidden></iframe>
<script>{script}</script>
</body></html>"""
    files["index.html"] = page.encode()
    return files


def main(*, production=False):
    origin = os.environ.get("CME_ORIGIN", "")
    webapp = os.environ.get("CME_WEBAPP_URL", "")
    if production and not origin and not webapp:
        webapp = (ROOT / "deploy" / "webapp.txt").read_text(encoding="utf-8").strip()
        if not webapp:
            raise SystemExit("Thiếu URL triển khai ứng dụng web.")
    if webapp and origin:
        raise SystemExit("Chỉ chọn một dịch vụ tra cứu.")
    files = launch_page(webapp) if webapp else ({"index.html": embed_page(origin)} if origin else demo_files())
    if OUTPUT.resolve() != OUTPUT:
        raise SystemExit("Thư mục xuất bản không được là liên kết.")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    # Fail closed on unknown files. Remove only obsolete generated demo assets.
    previous = list(OUTPUT.iterdir())
    for path in previous:
        if (path.name not in DEMO_FILES + PREVIOUS_ASSETS or path.is_symlink() or not path.is_file()
                or path.stat().st_nlink != 1):
            raise SystemExit("Có tệp lạ hoặc liên kết trong .local/pages. Đã dừng xuất bản.")
    for path in previous:
        if path.name not in files:
            path.unlink()
    for name, data in files.items():
        (OUTPUT / name).write_bytes(data)
    print("GitHub Pages", "CME" if origin or webapp else "demo", sorted(files))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--production", action="store_true")
    main(production=parser.parse_args().production)
