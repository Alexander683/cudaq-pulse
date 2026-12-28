# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Generate a seeded kernel corpus and independent Python language and /1 references."""

from __future__ import annotations

import argparse
import random
import runpy
from dataclasses import dataclass
from pathlib import Path

import cudaq_pulse as pulse
from cudaq_pulse._target import canonical_bytes, export
from cudaq_pulse.kernel.bytecode_bridge import _trace_kernel_with_builder
from cudaq_pulse.kernel.packed_ir_builder import PackedIRBuilder

from tests.export_v2.plugin import canonical


@dataclass(frozen=True)
class Operation:
    kind: str
    line: int = 0
    duration: int = 0
    amplitude: float = 0.0

    def source(self) -> tuple[str, str]:
        if self.kind == "sync":
            return "sync(d0, d1)", "sync(&mut d0, &mut d1)?;"
        if self.kind == "wait":
            return (
                f"wait(d{self.line}, {self.duration})",
                f"wait(&mut d{self.line}, {self.duration})?;",
            )
        arguments = f"{self.duration}, {self.amplitude}"
        if self.kind == "gaussian":
            arguments += f", {self.duration // 6}"
        waveform = f"{self.kind}({arguments})"
        return f"drive(d{self.line}, {waveform})", f"drive(&mut d{self.line}, {waveform}?)?;"


@dataclass(frozen=True)
class KernelSpec:
    name: str
    operations: tuple[Operation, ...]
    feedback: Operation | None

    def source(self) -> tuple[str, str]:
        python = [
            "@pulse.kernel",
            f"def {self.name}(q0, q1):",
            "    d0 = get_drive_line(q0)",
            "    d1 = get_drive_line(q1)",
        ]
        rust = [
            "#[cudaq_pulse::kernel]",
            f"fn {self.name}() -> BuildResult<()> {{",
            "    let q0 = qudit(0)?;",
            "    let q1 = qudit(1)?;",
            "    let mut d0 = drive_line(&q0)?;",
            "    let mut d1 = drive_line(&q1)?;",
        ]
        for operation in self.operations:
            py, rs = operation.source()
            python.append(f"    {py}")
            rust.append(f"    {rs}")
        if self.feedback is not None:
            py, rs = self.feedback.source()
            python.extend(
                [
                    "    receiver = get_readout_line(q0)",
                    "    sync(d0, d1, receiver)",
                    "    measured = readout(receiver, square(40, 0.125))",
                    "    if measured:",
                    f"        {py}",
                ]
            )
            rust.extend(
                [
                    "    let mut receiver = readout_line(&q0)?;",
                    "    sync(&mut d0, &mut d1, &mut receiver)?;",
                    "    let measured = readout(&mut receiver, square(40, 0.125)?)?;",
                    "    if measured {",
                    f"        {rs}",
                    "    }",
                ]
            )
        rust.extend(["    Ok(())", "}"])
        return "\n".join(python), "\n".join(rust)


def generate_specs(seed: int, count: int) -> list[KernelSpec]:
    rng = random.Random(seed)

    def draw(kind: str, line: int) -> Operation:
        return Operation(kind, line, rng.randrange(12, 73, 4), rng.randrange(1, 17) / 32)

    kinds = ("square", "gaussian")
    specs = []
    for index in range(count):
        operations = [draw(rng.choice(kinds), line) for line in (0, 1)]
        operations.extend(
            draw(rng.choice((*kinds, "wait", "sync")), rng.randrange(2))
            for _ in range(rng.randint(2, 8))
        )
        feedback = draw(rng.choice(kinds), 1) if rng.choice((False, True)) else None
        specs.append(KernelSpec(f"nightly_{index:04}", tuple(operations), feedback))
    return specs


def python_cases(source: Path, specs: list[KernelSpec], seed: int) -> dict:
    namespace = runpy.run_path(str(source))
    system = pulse.quantum_system("transmon_surface17")
    qudits = list(system.qudits[:2])
    cases = []
    for spec in specs:
        kernel = namespace[spec.name]
        builder = PackedIRBuilder(name=spec.name, clock_ghz=system.clock_ghz)
        builder.line_tones = system._line_tones
        builder.unroll_threshold = 0
        _trace_kernel_with_builder(kernel.__wrapped__, builder, qudits)
        program = pulse.compile(kernel, quantum_system=system).lower(*qudits)
        cases.append(
            {
                "name": spec.name,
                "packed_words": list(builder.get_buffer()),
                "flat": canonical(pulse.controller.export(program, version=1)).decode(),
            }
        )
    return {"seed": seed, "quantum_system": system.name, "target": export(system), "cases": cases}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", required=True, type=int)
    parser.add_argument("--cases", default=32, type=int)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if not 0 <= args.seed < 1 << 64 or args.cases < 1:
        parser.error("the seed must fit in an unsigned 64-bit integer and --cases must be positive")

    specs = generate_specs(args.seed, args.cases)
    python, rust = zip(*(spec.source() for spec in specs), strict=True)
    args.output.mkdir(parents=True, exist_ok=True)
    source = args.output / "kernels.py"
    source.write_text(
        "import cudaq_pulse as pulse\n"
        "from cudaq_pulse.ops import drive, gaussian, get_drive_line, get_readout_line, "
        "readout, square, sync, wait\n\n" + "\n\n".join(python) + "\n",
        encoding="utf-8",
    )
    names = "\n".join(f"    {spec.name}," for spec in specs)
    (args.output / "kernels.rs").write_text(
        "\n\n".join(rust) + f"\n\nconst RECORDERS: &[RecordKernel] = &[\n{names}\n];\n",
        encoding="utf-8",
    )
    print(f"Generated {len(specs)} kernel pairs with seed {args.seed}", flush=True)
    cases = python_cases(source, specs, args.seed)
    (args.output / "cases.json").write_bytes(canonical_bytes(cases))


if __name__ == "__main__":
    main()
