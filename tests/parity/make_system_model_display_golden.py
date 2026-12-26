# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture Python model text for the Rust system model P12 test."""

import json
from pathlib import Path

from cudaq_pulse.quantum_systems import Offset
from cudaq_pulse.quantum_systems.cat import CatModel
from cudaq_pulse.quantum_systems.neutral_atom import FluorescenceReadout, NeutralAtomModel


def run():
    cases = {
        "cats with unequal photons": CatModel(
            {2: 3, 0: 1}, {2: 2.25, 0: 4.0}, {0: 5, 1: 3, 2: 5, 3: 4}, 64, "eliminated"
        ),
        "cats with equal photons": CatModel({0: 1, 2: 3}, 4.0),
        "neutral atom": NeutralAtomModel(862.69e9),
        "absolute frequency": 5e9,
        "relative frequency": Offset(-1.25e8),
        "zero offset": Offset(-0.0),
        "unstated frequency": None,
        "fluorescence without errors": FluorescenceReadout(),
        "fluorescence with dark error": FluorescenceReadout(error_1to0=0.02),
        "fluorescence with bright error": FluorescenceReadout(error_0to1=0.01),
        "fluorescence with both errors": FluorescenceReadout(error_1to0=0.02, error_0to1=0.01),
    }
    values = {name: str(model) for name, model in cases.items()}
    Path(__file__).with_name("system_model_display.json").write_text(
        json.dumps(values, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    run()
