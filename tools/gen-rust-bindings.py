#!/usr/bin/env python3
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Regenerate the Rust C ABI bindings or check their native layouts."""

from __future__ import annotations

import argparse
import difflib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUST = ROOT / "rust"
HEADER = ROOT / "core/capi/include/cudaq-pulse-c/cudaq_pulse.h"
BINDINGS = RUST / "cudaq-pulse-sys/src/bindings.rs"
COUNTED = BINDINGS.with_name("counted.rs")
BINDGEN_VERSION = "0.72.1"
# Cover by-value arguments, counted input/output structs, embedded spans,
# fixed arrays, and the layout of records passed in arrays at the C boundary.
LAYOUT_STRUCTS = (
    "cqp_buffer",
    "cqp_error",
    "cqp_wire_type",
    "cqp_classical_schema",
    "cqp_wire_packet",
    "cqp_build_inputs",
    "cqp_result_wait",
    "cqp_calibration_length",
    "cqp_span_i64",
    "cqp_span_f64",
    "cqp_span_complex_f64",
    "cqp_static_zz",
    "cqp_cpu_program_options",
    "cqp_cpu_first_jump",
    "cqp_cpu_first_jumps",
    "cqp_walk_range",
    "cqp_detail_acquisition",
)
LICENSE = """\
// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0
"""


def generate() -> str:
    bindgen = shutil.which("bindgen")
    if not bindgen or subprocess.check_output([bindgen, "--version"], text=True).strip() != (
        f"bindgen {BINDGEN_VERSION}"
    ):
        raise ValueError(
            f"install bindgen with cargo install bindgen-cli --version {BINDGEN_VERSION} --locked"
        )
    bindings = subprocess.check_output(
        [
            bindgen,
            str(HEADER),
            "--allowlist-function",
            "^cqp_.*",
            "--allowlist-type",
            "^cqp_.*",
            "--allowlist-var",
            "^CQP_.*",
            "--no-prepend-enum-name",
            "--no-doc-comments",
            "--no-layout-tests",
            "--rust-target",
            "1.85",
            "--rust-edition",
            "2024",
            "--",
            "-x",
            "c",
            "-std=c11",
            # Use Clang's own standard headers and a consistent 64-bit C layout.
            "-ffreestanding",
            "--target=x86_64-unknown-linux-gnu",
        ],
        cwd=RUST,
        env={**os.environ, "RUST_LOG": "error"},
        text=True,
    )
    return LICENSE + "\n" + bindings


def counted_bindings(bindings: str) -> str:
    declarations = re.findall(r'^unsafe extern "C" \{\n(.*?)\n\}', bindings, re.M | re.S)
    if not declarations:
        raise ValueError("no C API declarations were generated")
    return (
        LICENSE
        + "\n// Automatically generated from bindings.rs by tools/gen-rust-bindings.py.\n\n"
        + "pub use super::bindings::*;\n\n"
        + "counted_functions! {\n"
        + "\n".join(declarations)
        + "\n}\n"
    )


def layout_fields(bindings: str) -> dict[str, list[str]]:
    structs = dict(re.findall(r"^pub struct (cqp_\w+) \{\n(.*?)^\}$", bindings, re.M | re.S))
    layouts = {}
    for name in LAYOUT_STRUCTS:
        fields = re.findall(r"^    pub (\w+):", structs.get(name, ""), re.M)
        if not fields:
            raise ValueError(f"no public fields found for {name} in {BINDINGS.name}")
        layouts[name] = fields
    return layouts


def layout_sources(layouts: dict[str, list[str]]) -> tuple[str, str]:
    c = [
        "#include <cudaq-pulse-c/cudaq_pulse.h>",
        "#include <stddef.h>",
        "#include <stdio.h>",
        "int main(void) {",
    ]
    rust = [
        "#[allow(dead_code, non_camel_case_types, non_snake_case, non_upper_case_globals)]",
        f"#[path = {json.dumps(str(BINDINGS), ensure_ascii=False)}]",
        "mod bindings;",
        "use std::mem::{align_of, offset_of, size_of};",
        "fn field_size<S, T>(_: fn(&S) -> &T) -> usize { size_of::<T>() }",
        "fn main() {",
    ]
    for name, fields in layouts.items():
        c.append(f'  printf("{name} size=%zu align=%zu\\n", sizeof({name}), _Alignof({name}));')
        rust.append(
            f'    println!("{name} size={{}} align={{}}", '
            f"size_of::<bindings::{name}>(), align_of::<bindings::{name}>());"
        )
        for field in fields:
            c.append(
                f'  printf("{name}.{field} offset=%zu size=%zu\\n", '
                f"offsetof({name}, {field}), sizeof((({name} *)0)->{field}));"
            )
            rust.append(
                f'    println!("{name}.{field} offset={{}} size={{}}", '
                f"offset_of!(bindings::{name}, {field}), "
                f"field_size(|value: &bindings::{name}| &value.{field}));"
            )
    c.extend(("  return 0;", "}"))
    rust.append("}")
    return "\n".join(c) + "\n", "\n".join(rust) + "\n"


def check_layouts() -> None:
    layouts = layout_fields(BINDINGS.read_text(encoding="utf-8"))
    c_source, rust_source = layout_sources(layouts)
    with tempfile.TemporaryDirectory(prefix="cqp-abi-layout-") as work:
        temp = Path(work)
        c_file, rust_file = temp / "layout.c", temp / "layout.rs"
        c_file.write_text(c_source, encoding="utf-8")
        rust_file.write_text(rust_source, encoding="utf-8")
        c_probe, rust_probe = temp / "layout-c", temp / "layout-rust"
        subprocess.run(
            [
                *shlex.split(os.environ.get("CC") or "cc"),
                "-std=c11",
                "-Wall",
                "-Wextra",
                "-Werror",
                "-pedantic",
                "-I",
                str(HEADER.parent.parent),
                str(c_file),
                "-o",
                str(c_probe),
            ],
            check=True,
        )
        subprocess.run(
            [
                os.environ.get("RUSTC") or "rustc",
                "--edition=2024",
                "-Dwarnings",
                str(rust_file),
                "-o",
                str(rust_probe),
            ],
            cwd=RUST,
            check=True,
        )
        c_layout = subprocess.check_output([str(c_probe)], text=True)
        rust_layout = subprocess.check_output([str(rust_probe)], text=True)
    if c_layout != rust_layout:
        diff = difflib.unified_diff(
            c_layout.splitlines(keepends=True),
            rust_layout.splitlines(keepends=True),
            fromfile="C compiler",
            tofile="Rust bindings",
        )
        raise ValueError("ABI layouts differ\n" + "".join(diff))
    print(f"Compared {len(layouts)} C ABI structs and {sum(map(len, layouts.values()))} fields")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="compare without rewriting the file")
    mode.add_argument(
        "--check-layouts",
        action="store_true",
        help="compare checked-in Rust layouts with native C compiler layouts",
    )
    args = parser.parse_args()
    try:
        if args.check_layouts:
            check_layouts()
            return 0
        bindings = generate()
        for path, expected in ((BINDINGS, bindings), (COUNTED, counted_bindings(bindings))):
            if not args.check:
                path.write_text(expected, encoding="utf-8")
            elif not path.is_file() or path.read_text(encoding="utf-8") != expected:
                raise ValueError(f"{path.name} differs. Run python tools/gen-rust-bindings.py")
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        print(f"gen-rust-bindings: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
