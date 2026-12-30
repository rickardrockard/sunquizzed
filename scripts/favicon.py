#!/usr/bin/env python3
"""Makes every copy of the logo from the symbol "logo" in frontend/public/icons.svg.

Change that symbol, run this, and commit what it wrote: the app's favicons, their copy in Keycloak's
theme and the logo beside the name on Keycloak's pages. In a favicon, an attribute x has the value of
data-tab-x, if there is one. It needs rsvg-convert (librsvg).

With --check it writes nothing and does not need it: it fails if a copy is not from the symbol.
favicon.ico says which drawing it was made from.
"""
import hashlib
import re
import struct
import subprocess
import sys
import urllib.parse
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "frontend/public"
THEME = ROOT / "keycloak/themes/sunquizzed/login/resources"
SVG = PUBLIC / "favicon.svg"
ICO = PUBLIC / "favicon.ico"
ICO_COPY = THEME / "img/favicon.ico"
CSS = THEME / "css/sunquizzed.css"


def find(pattern, path):
    match = re.search(pattern, path.read_text(), re.DOTALL | re.MULTILINE)
    if not match:
        sys.exit(f"{path.relative_to(ROOT)}: nothing matches {pattern}")
    return match.groups()


def svg(attributes, content):
    return f'<svg xmlns="http://www.w3.org/2000/svg" {attributes}>{content}</svg>'


def png(source, size, mark):
    """The drawing as a PNG of that size, with the mark in a text chunk."""
    command = ["rsvg-convert", "-w", str(size), "-h", str(size)]
    data = subprocess.run(command, input=source.encode(), capture_output=True, check=True).stdout
    chunk = b"tEXt" + mark
    chunk = struct.pack(">I", len(mark)) + chunk + struct.pack(">I", zlib.crc32(chunk))
    # Before the last chunk, IEND, which is 12 bytes.
    return data[:-12] + chunk + data[-12:]


def ico(images):
    """An .ico file of PNGs, given as (size, bytes)."""
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = len(header) + 16 * len(images)
    for size, data in images:
        header += struct.pack("<BBBBHHII", size, size, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    return header + b"".join(data for _, data in images)


def main():
    attributes, content = find(r'<symbol id="logo" ([^>]*)>(.*?)</symbol>', PUBLIC / "icons.svg")

    large = svg(attributes, re.sub(r' data-tab-[\w-]+="[^"]*"', "", content))
    tab = svg(attributes, re.sub(r' ([\w-]+)="[^"]*" data-tab-\1="([^"]*)"', r' \1="\2"', content))
    favicon = f"<!-- Made by scripts/favicon.py. -->\n{tab}\n"
    quoted = urllib.parse.quote(large.replace('"', "'"), safe=" =:/.-,'")
    line = f'  --icon-logo: url("data:image/svg+xml,{quoted}");'
    css = re.sub(r"^  --icon-logo: .*$", lambda _: line, CSS.read_text(), flags=re.MULTILINE)
    mark = b"Source\0" + hashlib.sha256(tab.encode()).hexdigest().encode()

    if sys.argv[1:] == ["--check"]:
        stale = [p for p, text in ((SVG, favicon), (CSS, css)) if not p.exists() or p.read_text() != text]
        stale += [p for p in (ICO, ICO_COPY) if not p.exists() or mark not in p.read_bytes()]
        if stale:
            names = ", ".join(str(p.relative_to(ROOT)) for p in stale)
            sys.exit(f"Not made from the symbol \"logo\": {names}. Run scripts/favicon.py.")
        return
    if sys.argv[1:]:
        sys.exit("usage: favicon.py [--check]")

    SVG.write_text(favicon)
    CSS.write_text(css)
    # For browsers without SVG favicons, and for Keycloak's pages, which name only this file.
    data = ico([(size, png(tab, size, mark)) for size in (16, 32, 48)])
    ICO.write_bytes(data)
    ICO_COPY.write_bytes(data)


if __name__ == "__main__":
    main()
