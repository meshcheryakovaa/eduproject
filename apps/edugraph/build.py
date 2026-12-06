#!/usr/bin/env python3
"""Build a self-contained EduGraph HTML with the standard library only."""
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"

def build():
    html = (SRC / "index.html").read_text(encoding="utf-8")
    for marker, filename, tag in [
        ("THEME", "theme.js", "script"),
        ("STYLE", "style.css", "style"),
        ("APP", "app.js", "script"),
    ]:
        token = f"<!-- EDUGRAPH:{marker} -->"
        if html.count(token) != 1:
            raise ValueError(f"Expected exactly one {token}")
        content = (SRC / filename).read_text(encoding="utf-8")
        if f"</{tag}>" in content.lower():
            raise ValueError(f"Unexpected closing {tag} in {filename}")
        html = html.replace(token, f"<{tag}>{content}</{tag}>", 1)
    return html.encode("utf-8")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "index.html")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    data = build()
    if args.check:
        if not args.output.is_file() or args.output.read_bytes() != data:
            parser.error(f"{args.output} is stale; run build.py")
        print(f"Verified {args.output} ({len(data)} bytes)")
    else:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(data)
        print(f"Built {args.output} ({len(data)} bytes)")

if __name__ == "__main__":
    main()
