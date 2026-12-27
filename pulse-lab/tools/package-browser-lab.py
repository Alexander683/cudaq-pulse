"""Build the static Pulse Lab deployment for a GitHub Pages project path."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import subprocess
from tempfile import TemporaryDirectory


APP = Path(__file__).resolve().parents[1]
ENGINE = ("pulse_engine.mjs", "pulse_engine.wasm")
BUILDER_FILES = ("pulse-builder.html", "pulse-builder.js", "pulse-builder.css", "visual.js", "visual.css",
                 "style.css", "instrument.css", "charts.js", "workspace-context.js")
NPM_NOTICES = re.compile(r"^(?:licen[cs]es?|notice|copying|copyright|third[ ._-]?party)", re.I)
# These build dependencies contribute runtime JavaScript or CSS.
BROWSER_BUILD_PACKAGES = {"node_modules/esbuild", "node_modules/tailwindcss", "node_modules/vite"}


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def copy_npm_notices(console, destination):
    packages = json.loads((console / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    inventory = []
    destination.mkdir(parents=True)
    for location, locked in sorted(packages.items()):
        if not location or (locked.get("dev") and location not in BROWSER_BUILD_PACKAGES):
            continue
        relative = Path(location).relative_to("node_modules")
        if ".." in relative.parts:
            raise ValueError(f"Invalid package location in the lockfile: {location}")
        package = console / location
        manifest = package / "package.json"
        if not manifest.is_file() and locked.get("optional"):
            continue
        installed = json.loads(manifest.read_text(encoding="utf-8"))
        if installed["version"] != locked["version"]:
            raise ValueError(f"Installed package differs from the lockfile: {location}")
        notices = [path for path in package.iterdir() if path.is_file() and NPM_NOTICES.match(path.name)]
        if installed["name"] == "victory-vendor":
            notices.extend(path for path in (package / "lib-vendor").glob("*/LICENSE") if path.is_file())
        published = []
        for source in sorted(notices):
            target = destination / relative / source.relative_to(package)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
            published.append(target.relative_to(destination).as_posix())
        inventory.append({
            "name": installed["name"],
            "version": installed["version"],
            "license": installed.get("license"),
            "notices": published,
        })
    (destination / "index.json").write_text(json.dumps(inventory, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", type=Path, required=True, help="Directory containing the linked browser Pulse ABI")
    parser.add_argument("--output", type=Path, required=True, help="New directory for the static application")
    parser.add_argument("--base", default="/cudaq-pulse/pulse-lab/", help="Absolute URL subpath with a trailing slash")
    parser.add_argument("--console", type=Path, default=APP / "console", help="Console source directory with npm dependencies installed")
    parser.add_argument("--notices", type=Path, help="Engine notices directory if it is outside the standard install tree")
    args = parser.parse_args()
    if not re.fullmatch(r"/(?:[A-Za-z0-9_.-]+/)*", args.base) or any(part in {".", ".."} for part in args.base.split("/")):
        parser.error("--base must be an absolute URL path ending with /")
    engine = args.engine.resolve(strict=True)
    if not all((engine / filename).is_file() for filename in ENGINE):
        parser.error("--engine must contain pulse_engine.mjs and pulse_engine.wasm")
    with (engine / ENGINE[1]).open("rb") as stream:
        if stream.read(8) != b"\0asm\x01\0\0\0":
            parser.error("pulse_engine.wasm is not a WebAssembly binary")
    notices = args.notices or engine.parent / "share" / "licenses" / "cudaq-pulse-c"
    if not all((notices / filename).is_file() for filename in ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES")):
        parser.error("Provide the installed engine LICENSE, NOTICE and THIRD_PARTY_NOTICES using --notices")
    output = args.output.absolute()
    if output.exists() or output.is_symlink():
        parser.error("Choose a new output directory for this browser build")
    output.parent.mkdir(parents=True, exist_ok=True)
    console = args.console.resolve(strict=True)
    with TemporaryDirectory(prefix=".pulse-browser-", dir=output.parent) as path:
        site = Path(path) / "site"
        subprocess.run(
            ["npm", "run", "build", "--", "--base", args.base, "--outDir", str(site), "--emptyOutDir"],
            cwd=console, env={**os.environ, "VITE_PULSE_RUNTIME": "browser"}, check=True,
        )
        (site / "engine").mkdir()
        for filename in ENGINE:
            shutil.copy2(engine / filename, site / "engine" / filename)
        shutil.copytree(notices, site / "licenses" / "cudaq-pulse-c")
        copy_npm_notices(console, site / "licenses" / "npm")
        shutil.copytree(APP / "tools" / "pages" / "LICENSES", site / "licenses" / "frontend")
        shutil.copytree(APP / "browser-starter", site / "starter")
        builder = site / "builder"
        builder.mkdir()
        for filename in BUILDER_FILES:
            shutil.copy2(APP / "web" / filename, builder / filename)
        catalog = runpy.run_path(str(APP / "pulselab" / "visual_catalog.py"))["catalog"]()
        (builder / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False) + "\n", encoding="utf-8")
        metadata = {
            "format": "cudaq-pulse.lab.browser/1",
            "base": args.base,
            "engine": {name: sha256(site / "engine" / name) for name in ENGINE},
            "licenses": {
                "engine": "licenses/cudaq-pulse-c/THIRD_PARTY_NOTICES",
                "npm": "licenses/npm/index.json",
                "frontend": "licenses/frontend/README.md",
            },
        }
        (site / "release.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
        (site / ".nojekyll").touch()
        site.rename(output)
    print(f"Built Pulse Lab at {output} for {args.base}")


if __name__ == "__main__":
    main()
