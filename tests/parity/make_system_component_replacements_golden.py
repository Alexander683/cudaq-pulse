# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Record typed component copies with selected fields replaced."""

import json
from pathlib import Path

from cudaq_pulse.quantum_systems import Amplifier, Drive, MicrowaveDrive
from cudaq_pulse.quantum_systems.neutral_atom import FluorescenceReadout
from cudaq_pulse.quantum_systems.tuning import ExchangeControl, FluxTuning, Table

GOLDEN = Path(__file__).with_name("system_component_replacements.json")


def replacement_fixture():
    amplitude = 0.25
    cases = {
        "drive": (Drive(amplitude_scale_rad_per_ns=0.8), {"amplitude_scale_rad_per_ns": 1.25}),
        "microwave": (
            MicrowaveDrive(amplitude_scale_rad_per_ns=0.9),
            {"amplitude_scale_rad_per_ns": None},
        ),
        "amplifier": (Amplifier(gain_db=18.0, noise_temperature_k=0.9), {"gain_db": 21.0}),
        "fluorescence": (FluorescenceReadout(error_1to0=0.1, error_0to1=0.2), {"error_1to0": 0.35}),
        "table": (
            Table([-1.0, 0.0, 1.0], [4.7e9, 4.9e9, 5.1e9], source="cooldown A"),
            {"values": [4.6e9, 4.8e9, 5e9]},
        ),
        "exchange": (
            ExchangeControl(
                unit="volt",
                amplitudes=[-1.0, 0.0, 1.0],
                exchange_hz=[-500.0, 200.0, 800.0],
                source="sweep A",
            ),
            {"unit": "mV", "exchange_hz": [-400.0, 100.0, 900.0]},
        ),
        "flux": (
            FluxTuning(
                ec_hz=1.65e8, ej_max_hz=2.6e10, asymmetry=0.47, idle_flux=0.5, source="fit A"
            ),
            {"idle_flux": 0.2, "source": "fit B"},
        ),
    }

    def fields(component):
        return {name: getattr(component, name) for name in component._fields}

    records = {}
    for name, (component, changes) in cases.items():
        original = fields(component)
        after = component.replace(**changes)
        assert fields(component) == original
        assert type(after) is type(component)
        records[name] = {"before": original, "changes": changes, "after": fields(after)}
        if name == "table":
            records[name]["at"] = after(amplitude)
        elif name == "exchange":
            records[name]["at"] = after.at(amplitude).exchange_hz
        elif name == "flux":
            records[name]["at"] = after.frequency_at(amplitude)
    return {"amplitude": amplitude, "components": records}


if __name__ == "__main__":
    GOLDEN.write_text(json.dumps(replacement_fixture(), indent=2, sort_keys=True) + "\n")
