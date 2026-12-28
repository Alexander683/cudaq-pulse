# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Build and test the browser-pinned CUDA-Q Pulse source with native CPU SDKs."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile


APP = Path(__file__).resolve().parents[1]


def executable(name, parser):
    path = shutil.which(str(name))
    if not path:
        parser.error(f"Executable unavailable: {name}")
    # Retain virtual-environment wrappers and rustup proxies.
    return Path(path).absolute()


def export_source(repository, revision, destination):
    destination.mkdir()
    command = ["git", "-C", str(repository), "archive", revision]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as export:
        with tarfile.open(fileobj=export.stdout, mode="r|") as archive:
            archive.extractall(destination, filter="data")
        if export.wait():
            raise subprocess.CalledProcessError(export.returncode, command)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pulse-repository", type=Path, required=True,
                        help="Local CUDA-Q Pulse Git repository containing the browser-pinned commit")
    parser.add_argument("--work-dir", type=Path, required=True, help="New directory for source, build and reports")
    parser.add_argument("--mlir-dir", type=Path, required=True, help="Pinned native LLVM/MLIR lib/cmake/mlir directory")
    parser.add_argument("--python", default=sys.executable,
                        help="Python 3.12 or newer with the pinned build and runtime dependencies")
    parser.add_argument("--cargo", default="cargo", help="Cargo executable from the intended Rust toolchain")
    parser.add_argument("--cargo-home", type=Path, help="Cargo cache directory. Defaults to a fresh cache under work-dir.")
    parser.add_argument("--offline", action="store_true", help="Use existing cached Rust dependencies")
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--case", action="append", help="Select explicit visual parity cases")
    args = parser.parse_args()

    if sys.platform not in {"darwin", "linux"} or args.jobs < 1:
        parser.error("Use Linux or macOS and a positive build parallelism.")
    python = executable(args.python, parser)
    cargo = executable(args.cargo, parser)
    mlir = args.mlir_dir.resolve()
    llvm = mlir.with_name("llvm")
    if not (mlir / "MLIRConfig.cmake").is_file() or not (llvm / "LLVMConfig.cmake").is_file():
        parser.error("Choose the native MLIR CMake directory with its sibling LLVM directory.")
    revision_path = APP / "tools" / "pages" / "build-browser-engine.sh"
    revision = re.search(r"^pulse_revision=([0-9a-f]{40})$", revision_path.read_text(), re.MULTILINE).group(1)
    repository = args.pulse_repository.resolve(strict=True)
    subprocess.run(["git", "-C", str(repository), "cat-file", "-e", revision + "^{commit}"], check=True)
    work = args.work_dir.resolve()
    if work.exists():
        parser.error("Choose a new work directory.")
    work.mkdir(parents=True)
    source = work / "source"
    build = work / "build"
    export_source(repository, revision, source)

    subprocess.run([
        "cmake", "-G", "Ninja", "-S", str(source), "-B", str(build), "-DCMAKE_BUILD_TYPE=Release",
        f"-DMLIR_DIR={mlir}", f"-DLLVM_DIR={llvm}", f"-DPython3_EXECUTABLE={python}",
        "-DCUDAQ_PULSE_BUILD_PYTHON=ON", "-DCUDAQ_PULSE_BUILD_CAPI=ON",
        "-DCUDAQ_PULSE_BUILD_OPT=OFF", "-DCUDAQ_PULSE_BUILD_TESTS=OFF",
        "-DCUDAQ_PULSE_BUILD_DOCS=OFF", "-DCUDAQ_PULSE_ENABLE_GPU=OFF",
    ], check=True)
    subprocess.run(["cmake", "--build", str(build), "--parallel", str(args.jobs), "--target", "pulse"], check=True)

    cargo_home = args.cargo_home.resolve() if args.cargo_home else work / "cargo-home"
    cargo_target = work / "cargo-target"
    rust_environment = {**os.environ, "CARGO_HOME": str(cargo_home), "CARGO_TARGET_DIR": str(cargo_target),
                        "PATH": str(cargo.parent) + os.pathsep + os.environ.get("PATH", "")}
    rust_info = subprocess.check_output(["rustc", "-vV"], text=True, env=rust_environment)
    host = next(line.removeprefix("host: ") for line in rust_info.splitlines() if line.startswith("host: "))
    fetch = [str(cargo), "fetch", "--locked", "--target", host, "--manifest-path", str(source / "rust" / "Cargo.toml")]
    if args.offline:
        fetch.append("--offline")
    subprocess.run(fetch, env=rust_environment, check=True)

    suffix = "dylib" if sys.platform == "darwin" else "so"
    library = build / "core" / "capi" / f"libcudaq_pulse_c.{suffix}"
    profile = work / "pulse-lab.json"
    profile.write_text(json.dumps({"pulse_revision": revision, "environment": {
        "python": str(python), "cargo": str(cargo), "capi_library": str(library.resolve(strict=True)),
        "rust_crate": str(source / "rust" / "cudaq-pulse"), "cargo_home": str(cargo_home),
        "cargo_target_dir": str(cargo_target), "offline": True,
        "variables": {"PYTHONPATH": str(build / "python")},
    }}, indent=2) + "\n", encoding="utf-8")

    flags = ["--profile", str(profile), "--scratch", str(work)]
    cases = [flag for case in args.case or () for flag in ("--case", case)]
    subprocess.run([str(python), "-B", "-m", "tests.check_visual_parity", *flags, *cases,
                    "--include-abi-035", "--report", str(work / "visual-parity.json")],
                   cwd=APP, check=True)
    subprocess.run([str(python), "-B", "-m", "tests.check_rust_motion", *flags], cwd=APP, check=True)
    print(f"Native Pulse SDK parity passed for {revision}. Reports and profile are in {work}.")


if __name__ == "__main__":
    main()
