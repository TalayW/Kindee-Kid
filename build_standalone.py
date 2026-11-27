"""Bundle the app shell for offline review, preserving script order and Thai text.

The hosted HTTPS app is preferred for live camera permission.
AI still requires a configured backend. No API key is embedded here.
"""
from pathlib import Path
from urllib.parse import quote, urlsplit
import re

root = Path(__file__).resolve().parent
html = (root / "index.html").read_text(encoding="utf-8")


def local_asset(url):
    parsed = urlsplit(url)
    if parsed.scheme or parsed.netloc:
        raise ValueError(f"Expected a local app asset: {url}")
    asset = (root / parsed.path).resolve()
    if not asset.is_relative_to(root):
        raise ValueError("Asset is outside the app directory")
    return asset


def inline_style(match):
    content = local_asset(match.group(1)).read_text(encoding="utf-8")
    return "<style>\n" + content.replace("</style", "<\\/style") + "\n</style>"


scripts = []


def inline_script(match):
    source = local_asset(match.group(1)).read_text(encoding="utf-8")
    scripts.append("<script>\n" + source.replace("</script", "<\\/script") + "\n</script>")
    return ""


html = re.sub(r'<link\s+rel="manifest"\s+href="[^"]+"\s*>', "", html)
html = re.sub(r'<link\s+rel="stylesheet"\s+href="([^"]+)"\s*>', inline_style, html)
html = re.sub(r'<script\s+src="([^"]+)"(?:\s+defer)?\s*></script>', inline_script, html)
icon = (root / "icon.svg").read_text(encoding="utf-8")
icon_uri = "data:image/svg+xml;charset=utf-8," + quote(icon, safe="")
html = html.replace('href="icon.svg"', f'href="{icon_uri}"').replace('src="icon.svg"', f'src="{icon_uri}"')
html = html.replace("</body>", "\n".join(scripts) + "\n</body>")
output = root.parent / "kindee-ai-standalone.html"
output.write_text(html, encoding="utf-8")
print(output)
