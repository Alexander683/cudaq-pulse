# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture Python's processor usage for resolved and unresolved link instances."""

import json
from pathlib import Path

from cudaq_pulse._target import export

from tests.test_per_controller_links import _device, _lower, two_rounds, with_unread_call


def usage(kernel, system):
    lowered = _lower(kernel, system)
    report = lowered.controller_usage
    return {
        "processors": [
            {
                "controller": row.controller,
                "processor": processor.index,
                "calls": processor.calls_per_shot,
                "bytes": processor.bytes_per_shot,
                "peak": processor.peak_concurrent_calls,
                "functions": {fn.function: fn.calls_per_shot for fn in processor.functions},
            }
            for row in report.controllers
            for processor in row.processors
        ],
        "off_board": report.off_board,
        "links": [
            {"controller": row.controller, "calls": row.calls_per_shot, "bytes": row.bytes_per_shot}
            for row in report.links
        ],
    }


def main():
    with_processors = _device(True, processors=True)
    without_processors = _device(True)
    data = {
        "target": export(with_processors),
        "cases": {
            "resolved": usage(two_rounds, with_processors),
            "unknown": usage(with_unread_call, with_processors),
            "off_board": usage(with_unread_call, without_processors),
        },
    }
    Path(__file__).with_name("controller_usage_placement.json").write_text(
        json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
