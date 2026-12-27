# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture default and explicit Python controller settings for the Rust view."""

import json
from pathlib import Path

from cudaq_pulse import Controller, ns


def main():
    explicit = {
        "clock_ghz": 2.0,
        "cycles_per_timestep": 4,
        "instruction_cycles": 8,
        "min_idle_cycles": 4,
        "min_pulse_cycles": 8,
        "max_pulse_cycles": 128,
        "sample_rate_ghz": 4.0,
        "waveform_memory_samples": 2048,
        "max_frequencies_per_line": 3,
        "max_amplitude": 0.75,
        "detector_recovery_cycles": 16,
        "feedback_latency_cycles": 12,
        "acquisition_stop_dead_cycles": 8,
        "max_pulses": 64,
        "max_fine_delay_ns": 1.0,
        "alignment_tolerance_cycles": 0.125,
        "supports_timeouts": False,
        "max_instructions": 256,
        "max_program_duration": 400 * ns,
        "waveform_memory": "shared",
        "persistent_frames": True,
        "blocks_on_calls": True,
        "space_updates": True,
        "clock_skew_cycles": 2,
        "model": "Sample Station",
        "version": "2.4",
        "max_slew_per_ns": 0.5,
        "max_frequency_offset_hz": 80e6,
        "max_condition_readouts": 2,
        "fine_delay_step_ns": 0.25,
    }
    configured = Controller(**explicit)
    cases = {
        "implicit": {},
        "default_file": Controller().as_dict(),
        "configured": configured.as_dict(),
    }
    expected = {
        name: {key: getattr(controller, key) for key in explicit}
        for name, controller in (
            ("implicit", Controller()),
            ("default_file", Controller()),
            ("configured", configured),
        )
    }
    output = {"records": cases, "settings": expected}
    Path(__file__).with_name("controller_scalar_settings.json").write_text(
        json.dumps(output, allow_nan=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
