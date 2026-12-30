"""Package a single paste-ready Apps Script file on the GitHub runner. No data access."""
import base64
import json
import re

from scripts.build_pages import OUTPUT, ROOT
from server.workbook import LAYOUTS, STATUSES


def bundle():
    frontend = ROOT / "frontend"
    page = (frontend / "index.html").read_text(encoding="utf-8")
    css = (frontend / "style.css").read_text(encoding="utf-8")
    js = (frontend / "app.js").read_text(encoding="utf-8")
    # The demo fixtures and handlers never run in either Google deployment mode.
    js = re.sub(r"// demo:start.*?// demo:end", "", js, flags=re.S)
    page = re.sub(r'<section id="demo" hidden>.*?</section>', '<section id="demo" hidden></section>', page, flags=re.S)
    logo = base64.b64encode((frontend / "logo-bvtn.png").read_bytes()).decode("ascii")
    # HtmlService ignores meta tags in the file, and inline scripts cannot use defer.
    page = page.replace('<link rel="icon" href="logo-bvtn.png" type="image/png">', "")
    page = page.replace('src="logo-bvtn.png"', f'src="data:image/png;base64,{logo}"')
    page = page.replace('<link rel="stylesheet" href="style.css">', f'<style>{css}</style>')
    page = page.replace('<script defer src="app.js"></script>', "")
    mode = """const mode = document.querySelector('meta[name="demo"]').content;"""
    if js.count(mode) != 1 or "</script" in js.lower() or "</style" in css.lower():
        raise ValueError("Kiểm tra cấu trúc giao diện.")
    js = js.replace(mode, "const mode = 'apps';")
    page = page.replace("</body>", f"<script>{js}</script></body>")
    layouts = {key: value._asdict() for key, value in LAYOUTS.items()}
    files = [ROOT / "apps-script" / name for name in ("Records.gs", "Portal.gs")]
    return "\n\n".join([
        "// CME · Dán toàn bộ vào Code.gs trong bản Google Trang tính riêng đã kiểm tra.",
        "const LAYOUTS_ = " + json.dumps(layouts, ensure_ascii=False) + ";",
        "const STATUSES_ = " + json.dumps(STATUSES, ensure_ascii=False) + ";",
        *(file.read_text(encoding="utf-8") for file in files),
        "function portalHtml_(direct) { const page = " + json.dumps(page, ensure_ascii=False) + ";\n"
        """  return direct ? page.replace("const mode = 'apps';", "const mode = 'direct';") : page; }\n""",
    ])


if __name__ == "__main__":
    if OUTPUT.resolve() != OUTPUT:
        raise SystemExit("Thư mục không hợp lệ.")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with (OUTPUT / "CME.gs.txt").open("x", encoding="utf-8") as output:
        output.write(bundle())
