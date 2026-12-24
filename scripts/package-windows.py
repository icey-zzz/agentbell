#!/usr/bin/env python3
"""Assemble a portable Windows x64 ZIP from two pinned official runtime ZIPs."""

import argparse
import hashlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
VERSION = "0.7.0-alpha.1"
ARCHIVE = f"AgentBell-v{VERSION}-windows-x64.zip"
NODE = "node-v26.15.1-win-x64"
# Cross-check against the GitHub release digest and nodejs.org/dist/v26.15.1/SHASUMS256.txt.
ELECTRON_ZIP = (
    "https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip",
    "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3",
)
NODE_ZIP = (
    f"https://nodejs.org/dist/v26.15.1/{NODE}.zip",
    "d2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e",
)
APP_FILES = """
    LICENSE engine.js desktop.js cases.js shared-i18n.js native-i18n.js menu-model.js
    adapters.cjs private.cjs titles.cjs
    icons/NOTICE.md icons/agentbell.png icons/left.png icons/right.png
    icons/antigravity.png icons/claude.png icons/codex.png icons/gemini.png icons/pi.png icons/trae.png
    windows/main.cjs windows/preload.cjs windows/model.cjs windows/renderer.js
    windows/index.html windows/style.css windows/hooks.cjs windows/collector.cjs windows/recent.cjs
""".split()


def verified_runtime(cache, spec, download):
    url, digest = spec
    path = cache / url.rsplit("/", 1)[-1]
    if download and not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=cache) as work:
            tmp = Path(work) / "runtime.zip"
            subprocess.run(["curl", "-q", "-fsSL", "--proto", "=https", "--retry", "2",
                            "--max-time", "600", "--output", str(tmp), url], check=True)
            if hashlib.sha256(tmp.read_bytes()).hexdigest() != digest:
                raise ValueError(f"Download checksum mismatch for {path.name}")
            with tmp.open("rb") as source, path.open("xb") as dest:
                shutil.copyfileobj(source, dest)
    # Open the same bytes we checked, even if the local cache changes.
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Cache checksum mismatch for {path.name}")
    return zipfile.ZipFile(io.BytesIO(data))


def app_files(root):
    # Never recurse over a checkout. A stray config, session or local dependency
    # must not become part of the downloadable app.
    files = {}
    for relative in APP_FILES + ["windows/README.md"]:
        path = root / relative
        if (path.resolve() != path or path.is_symlink() or not path.is_file()
                or path.stat().st_nlink != 1 or not path.stat().st_size):
            raise ValueError(f"Missing, empty or linked input: {relative}")
        target = "README.md" if relative == "windows/README.md" else "resources/app/" + relative
        files[target] = path.read_bytes()
    manifest = {"name": "agentbell", "productName": "AgentBell", "version": VERSION,
                "main": "windows/main.cjs", "license": "MIT"}
    files["resources/app/package.json"] = (json.dumps(manifest, indent=2) + "\n").encode()
    return files


def copy_member(out, name, source, hashes):
    info = zipfile.ZipInfo("AgentBell/" + name, (1980, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 0  # Windows. No host account, timestamps or extended attributes.
    info.external_attr = 0x20
    digest = hashlib.sha256()
    with out.open(info, "w") as dest:
        while chunk := source.read(1024 * 1024):
            digest.update(chunk)
            dest.write(chunk)
    hashes[info.filename] = digest.digest()


def assemble(files, cache, download, archive):
    hashes = {}
    with zipfile.ZipFile(archive, "x") as out:
        with verified_runtime(cache, ELECTRON_ZIP, download) as electron:
            rename = {"electron.exe": "AgentBell.exe", "electron_wer.dll": "AgentBell_wer.dll"}
            for name in sorted(electron.namelist()):
                if name.endswith("/") or name == "resources/default_app.asar":
                    continue
                with electron.open(name) as member:
                    copy_member(out, rename.get(name, name), member, hashes)
        with verified_runtime(cache, NODE_ZIP, download) as node:
            for name, dest in (("node.exe", "node.exe"), ("LICENSE", "node-LICENSE.txt")):
                with node.open(NODE + "/" + name) as member:
                    copy_member(out, "resources/" + dest, member, hashes)
        for name, data in files.items():
            copy_member(out, name, io.BytesIO(data), hashes)
    # Verify every member after compression, including both original executables.
    with zipfile.ZipFile(archive) as result:
        if result.namelist() != list(hashes):
            raise ValueError("Unexpected or duplicate archive entries")
        for name, expected in hashes.items():
            digest = hashlib.sha256()
            with result.open(name) as member:
                while chunk := member.read(1024 * 1024):
                    digest.update(chunk)
            if digest.digest() != expected:
                raise ValueError(f"Incorrect output bytes for {name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True, help="Directory with the official release ZIPs")
    parser.add_argument("--download", action="store_true", help="Fetch missing runtime ZIPs with curl")
    parser.add_argument("--out", type=Path, required=True, help="New or empty output directory")
    args = parser.parse_args()
    files = app_files(ROOT)
    args.out.mkdir(parents=True, exist_ok=True)
    if any(args.out.iterdir()):
        parser.error("Output directory is not empty")
    with tempfile.TemporaryDirectory(dir=args.out) as work:
        packed = Path(work) / ARCHIVE
        assemble(files, args.cache, args.download, packed)
        digest = hashlib.sha256(packed.read_bytes()).hexdigest()
        with packed.open("rb") as src, (args.out / ARCHIVE).open("xb") as dst:
            shutil.copyfileobj(src, dst)
        checksum = f"{digest}  {ARCHIVE}\n"
        with (args.out / "SHA256SUMS.txt").open("x", encoding="ascii", newline="\n") as f:
            f.write(checksum)
        print(checksum, end="")


if __name__ == "__main__":
    main()
