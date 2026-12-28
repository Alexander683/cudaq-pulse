# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Record active-reset idle window decisions, schedules, and branch probabilities."""

import json
import math
import sys
from pathlib import Path

import cudaq_pulse as pulse
from cudaq_pulse._idle_fills import LeftAloneError
from cudaq_pulse._idle_reads import NotPlainError
from cudaq_pulse.quantum_systems import MicrowaveDrive, OscillatorModel, PhysicalQudit

SCALE = math.pi / 4.0


@pulse.kernel
def host(a, b, span: int, sync_readout_inside: bool):
    da, db, ra = get_drive_line(a), get_drive_line(b), get_readout_line(a)
    drive(da, square(40, 0.1))
    drive(db, square(40, 0.1))
    sync(da, db, ra)
    if sync_readout_inside:
        first = span // 2
        drive(db, square(first, 0.01))
        sync(db, ra)
        drive(db, square(span - first, 0.01))
    else:
        drive(db, square(span, 0.01))
    sync(da, db, ra)
    drive(da, square(40, 0.05))
    sync(da, ra)
    return readout(ra, square(200, 0.05))


@pulse.kernel
def active_reset(a, _window):
    d, r = get_drive_line(a), get_readout_line(a)
    sync(d, r)
    outcome = readout(r, square(200, 0.05))
    sync(d, r)
    if outcome:
        drive(d, square(40, 0.2))


def _lower_with_diagnostic(replacing, qudits, span, sync_readout_inside, diagnostic):
    # The frontend catches these diagnostics before returning its window report.
    caught = None

    def trace(_frame, event, arg):
        nonlocal caught
        if event == "exception" and arg[0] is diagnostic:
            caught = arg[1]
        return trace

    previous = sys.gettrace()
    sys.settrace(trace)
    try:
        program = replacing.lower(*qudits, span, sync_readout_inside)
    finally:
        sys.settrace(previous)
    assert caught is not None, f"the {span}-cycle window must exercise {diagnostic.__name__}"
    return program, caught


def _window(window, diagnostic):
    return {
        "qudit": window.qudit,
        "start_cycles": window.start,
        "end_cycles": window.end,
        "filled": window.filled,
        "result": window.result,
        "diagnostic": type(diagnostic).__name__,
    }


def _left_alone_window(compiled, replacing, qudits, span, *, sync_readout_inside):
    program, diagnostic = _lower_with_diagnostic(
        replacing, qudits, span, sync_readout_inside, LeftAloneError
    )
    (window,) = program.idle_windows
    assert diagnostic.windows == {(window.qudit, window.start, window.end): window.result}
    plain = compiled.lower(*qudits, span, sync_readout_inside)
    assert list(program.schedule) == list(plain.schedule)
    return _window(window, diagnostic)


def fixture():
    system = pulse.quantum_system(
        name="idle reset reference",
        qudits={
            index: PhysicalQudit(
                index,
                5e9 + index * 1e8,
                0.0,
                0.0,
                drive=MicrowaveDrive(amplitude_scale_rad_per_ns=SCALE),
            )
            for index in range(2)
        },
        clock_ghz=2.0,
        model=OscillatorModel(levels={0: 2, 1: 2}),
    )
    compiled = pulse.compile(host, quantum_system=system, schedule="asap")
    rule = pulse.IdleReplacement(
        active_reset, threshold=100, align="start", qudits=[system.qudits[0]]
    )
    replacing = compiled.replace_idle(rule)
    program, reading = _lower_with_diagnostic(replacing, system.qudits, 2000, False, NotPlainError)
    (filled_window,) = program.idle_windows
    result = pulse.simulate(program, dt_ns=0.25)
    return {
        "filled_window": _window(filled_window, reading),
        "short_window": _left_alone_window(
            compiled, replacing, system.qudits, 120, sync_readout_inside=False
        ),
        "busy_readout_window": _left_alone_window(
            compiled, replacing, system.qudits, 2000, sync_readout_inside=True
        ),
        "pulses": sorted(
            (e.kind, e.qudit, e.start, e.end)
            for e in program.schedule
            if e.kind in ("drive", "readout")
        ),
        "branches": sorted((list(b.levels), b.probability) for b in result.branches),
    }


def main():
    Path(__file__).with_name("idle_active_reset.json").write_text(
        json.dumps(fixture(), indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
