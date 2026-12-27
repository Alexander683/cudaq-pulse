# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture the Python usage diagnostics for scheduled controller link traffic."""

import json
from dataclasses import asdict
from pathlib import Path
from types import SimpleNamespace

import cudaq_pulse as pulse
from cudaq_pulse import Link
from cudaq_pulse._controller_cost import _Found, _link_usage
from cudaq_pulse._target import export
from cudaq_pulse.controller import LimitExceeded


def record(limit):
    return asdict(limit) | {"over": limit.over}


def link_case(name, controller, starts, due, slots, slot_bytes):
    link = Link(slots=slots, slot_bytes=slot_bytes)
    # A 24-byte header and an eight-byte request argument.
    function = SimpleNamespace(name="notify", args=(SimpleNamespace(wire_bytes=8),), results=())
    machine = SimpleNamespace(link=lambda _: link)
    program = SimpleNamespace(options=SimpleNamespace(machine=machine), classical=(function,))
    calls = [
        SimpleNamespace(
            link=7,
            link_name=name,
            controller=controller,
            compiled_name=function.name,
            submit_cycles=start,
            due_cycles=end,
        )
        for start, end in zip(starts, due, strict=True)
    ]
    found = _Found()
    (usage,) = _link_usage(program, calls, found)
    return {"link": asdict(usage), "exceeded": [record(item) for item in found.exceeded]}


@pulse.classical(max_latency_ns=80, link="first")
def first() -> bool:
    return True


@pulse.classical(max_latency_ns=80, link="second")
def second() -> bool:
    return True


@pulse.kernel
def two_links(a, b):
    first_call = first.submit()
    second_call = second.submit()
    if first_call.result():
        drive(get_drive_line(a), square(20, 0.1))
    if second_call.result():
        drive(get_drive_line(b), square(20, 0.1))


def processor_case():
    system = pulse.quantum_system("transmon_surface17")
    processor = pulse.Processor(links=["first", "second"], max_concurrent_calls=2)
    control = pulse.ControlSystem(
        controllers=[pulse.Controller(processors=[processor])],
        links={name: Link(slots=1) for name in ("first", "second")},
    )
    compiled = pulse.compile(
        two_links, quantum_system=system, control_system=control, schedule="asap"
    )
    usage = compiled.lower(*system.qudits[:2]).controller_usage
    return {
        "control_system": export(system, control)["control_system"],
        "processor_peak": usage.controllers[0].processors[0].peak_concurrent_calls,
        "link_peaks": [row.peak_slots_used for row in usage.links],
    }


def main():
    cases = {
        "fits exactly": link_case("controller", None, [0, 8], [8, 16], 1, 32),
        "shared numeric link": link_case(None, None, [0, 1], [8, 9], 1, 32),
        "named controller instance": link_case("read'out", 2, [0, 1, 2], [8, 9, 10], 1, 28),
        "slots fit but the message is too large": link_case("controller", 0, [0], [8], 1, 28),
    }
    fractional = LimitExceeded("fit__1", "max_latency_ns", 4.25, 4.0, "ns")
    Path(__file__).with_name("controller_link_limits.json").write_text(
        json.dumps(
            {
                "cases": cases,
                "fractional": record(fractional),
                "shared_processor": processor_case(),
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
