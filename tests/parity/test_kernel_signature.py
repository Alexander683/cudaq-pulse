# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Check the named arguments and carrier slots shared with the Rust kernel fixture."""

import inspect
import json
from pathlib import Path

import cudaq_pulse as pulse
import pytest


@pulse.kernel
def fixed(q, amplitude: float, duration: int):
    drive(get_drive_line(q), square(duration, amplitude))


@pulse.kernel
def placed(carrier: pulse.Qudit, amplitude: float, duration: int):
    drive(get_drive_line(carrier), square(duration, amplitude))


@pytest.mark.parametrize("name,recorded", [("fixed", fixed), ("placed", placed)])
def test_kernel_signature(name, recorded):
    reference = json.loads(Path(__file__).with_name("kernel_signature.json").read_bytes())[name]
    annotations = inspect.signature(recorded).parameters
    assert list(recorded.static_parameters) == reference["static"]
    assert list(recorded.runtime_parameters) == reference["runtime"]
    assert [
        name for name in recorded.runtime_parameters if annotations[name].annotation is pulse.Qudit
    ] == reference["runtime_carriers"]
