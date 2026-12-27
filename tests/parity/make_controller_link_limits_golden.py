# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture the Python usage diagnostics for scheduled controller link traffic."""

import json
from dataclasses import asdict
from pathlib import Path
from types import SimpleNamespace

from cudaq_pulse import Link
from cudaq_pulse._controller_cost import _Found, _link_usage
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


def main():
    cases = {
        "fits exactly": link_case("controller", None, [0, 8], [8, 16], 1, 32),
        "shared numeric link": link_case(None, None, [0, 1], [8, 9], 1, 32),
        "named controller instance": link_case("read'out", 2, [0, 1, 2], [8, 9, 10], 1, 28),
        "slots fit but the message is too large": link_case("controller", 0, [0], [8], 1, 28),
    }
    fractional = LimitExceeded("fit__1", "max_latency_ns", 4.25, 4.0, "ns")
    Path(__file__).with_name("controller_link_limits.json").write_text(
        json.dumps({"cases": cases, "fractional": record(fractional)}, indent=2) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
