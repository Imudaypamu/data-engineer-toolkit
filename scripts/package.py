#!/usr/bin/env python3
"""Zip the extension for Edge Add-ons / Chrome Web Store, or for "Load unpacked" testing.
Standard library only. Usage: python scripts/package.py  ->  dist/<name>-<version>.zip"""
import json, pathlib, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", ".github", "test", "scripts", "dist", "docs", "node_modules"}
SKIP_FILES = {".gitignore", ".gitattributes", "README.md", "CHANGELOG.md"}

manifest = json.loads((ROOT / "manifest.json").read_text("utf-8"))
out = ROOT / "dist" / f"{ROOT.name}-{manifest['version']}.zip"
out.parent.mkdir(exist_ok=True)
files = [f for f in sorted(ROOT.rglob("*")) if f.is_file()
         and not (set(f.relative_to(ROOT).parts[:-1]) & SKIP_DIRS) and f.name not in SKIP_FILES]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        z.write(f, f.relative_to(ROOT).as_posix())
print(f"{out.relative_to(ROOT)}: {len(files)} files, {out.stat().st_size // 1024} KB")
