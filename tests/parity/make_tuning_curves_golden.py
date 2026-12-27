# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Record Python interpolation and phased exchange for the Rust tuning tests."""

import json
from copy import deepcopy
from pathlib import Path

from cudaq_pulse import QuantumSystem, QuantumSystemDefinitionError
from cudaq_pulse.quantum_systems.transmon_model import (
    ChargeCoupledPair,
    TransmonCircuit,
    anchored_charge_coupling_hz,
)
from cudaq_pulse.quantum_systems.tuning import CouplingPoint, ExchangeControl, FluxTuning, Table

FLUX = {"ec_hz": 1.65e8, "ej_max_hz": 2.6e10, "asymmetry": 0.47, "idle_flux": 0.5}


def system_case():
    amplitudes = [-1.0, 0.0, 1.0]
    definition = {
        "name": "curves",
        "qudits": [
            {
                "index": index,
                "frequency_hz": frequency,
                "anharmonicity_hz": -200e6,
                "t1_us": 0.0,
                "t2_star_us": 0.0,
            }
            for index, frequency in [(0, 5e9), (2, 5.2e9), (3, 5.35e9)]
        ],
        "couplings": [
            {"qudits": [0, 2], "strength_hz": 200.0},
            {"qudits": [2, 3], "strength_hz": -3000.0},
        ],
        "tunings": [
            {"qudit": 0, "kind": "table", "amplitudes": amplitudes, "values": [4.9e9, 5e9, 5.1e9]},
            {"qudit": 2, "kind": "flux", **FLUX, "source": "fit"},
        ],
        "controls": [
            {
                "qudits": [2, 0],
                "kind": "exchange",
                "unit": "volt",
                "amplitudes": amplitudes,
                "exchange_hz": [-500.0, 200.0, 800.0],
            },
            {
                "qudits": [2, 3],
                "kind": "table",
                "amplitudes": amplitudes,
                "values": [-5000.0, -3000.0, 3000.0],
                "source": "scoped",
            },
        ],
    }
    system = QuantumSystem.from_dict(definition)
    serialized = system.as_dict()
    names = ["idle exchange mismatch", "duplicate control", "unknown qudit"]
    cases = [deepcopy(definition) for name in names]
    cases[0]["controls"][0]["exchange_hz"][1] = 1000.0
    cases[1]["controls"].append(cases[1]["controls"][0] | {"qudits": [0, 2]})
    cases[2]["tunings"][0]["qudit"] = 1
    failures = []
    for name, invalid in zip(names, cases, strict=True):
        try:
            QuantumSystem.from_dict(invalid)
        except QuantumSystemDefinitionError as error:
            failures.append(
                {
                    "name": name,
                    "input": invalid,
                    "problems": [[p.path, p.message] for p in error.problems],
                }
            )
        else:
            raise AssertionError(name)
    return {
        "definition": definition,
        "serialized": {key: serialized[key] for key in ("tunings", "controls")},
        "tuning_hz": system.physical_qudits[0].tuning(-0.25),
        "flux_hz": system.physical_qudits[2].tuning.frequency_at(-0.25),
        "control_hz": [coupling.control(-0.25) for coupling in system.couplings],
        "failures": failures,
    }


def circuit_case():
    circuit = TransmonCircuit(FLUX["ec_hz"], FLUX["ej_max_hz"], FLUX["asymmetry"], "D4")
    flux = 0.25
    energies, charge = circuit.eigensystem(flux, 5)
    f01 = circuit.f01_hz(flux)
    f12 = circuit.f12_hz(flux)
    return {
        "display": repr(circuit),
        "flux": flux,
        "energies": energies.tolist(),
        "charge": charge.tolist(),
        "ej_hz": circuit.ej_hz(flux),
        "f01_hz": f01,
        "f12_hz": f12,
        "anharmonicity_hz": circuit.anharmonicity_hz(flux),
        "curvature": circuit.flux_curvature_hz(flux),
        "inverse": [circuit.flux_for_f01(f01), circuit.flux_for_f12(f12)],
    }


def pair_case():
    a = TransmonCircuit(1.65e8, 2.6e10, 0.47, "D4")
    b = TransmonCircuit(1.8e8, 2.8e10, 0.54, "X2")
    pair = ChargeCoupledPair(a, b, 4.2e6, 3)
    flux = (0.22, 0.36)
    frequency = (a.f01_hz(flux[0]), b.f01_hz(flux[1]))
    avoided = [[hz, pair.j2_hz(hz)] for hz in (4.9e9, 3.1e9)]
    anchor_hz, measured = avoided[0]
    return {
        "display": repr(pair),
        "flux": flux,
        "frequency": frequency,
        "hamiltonian": pair.hamiltonian(*flux).tolist(),
        "spectrum": [[i, j, value] for (i, j), value in pair.dressed_spectrum(*flux).items()],
        "exchange": pair.exchange_hz(*frequency),
        "j_qq": pair.j_qq_hz(*flux),
        "zz": pair.idle_zz_hz(*flux),
        "gap": pair.gap_11_02_hz(*flux),
        "splitting": pair.splitting_11_02_hz(*flux),
        "avoided": avoided,
        "fit": [anchor_hz, measured, anchored_charge_coupling_hz(a, b, measured, anchor_hz, 3)],
    }


def capture():
    amplitudes = [-1.0, 0.0, 0.5, 1.0]
    samples = [-2e6, 0.25, 2e6, 6e6]
    source = "room 'A'"
    unit = "volt"
    table = Table(amplitudes, samples, source=source)
    exchange = ExchangeControl(unit=unit, amplitudes=amplitudes, exchange_hz=samples, source=source)
    real = [
        [x, table(x), exchange.at(x).exchanges_hz[((0, 1), (1, 0))]]
        for x in [-1.0, -0.25, 0.0, 0.2, 0.5, 0.75, 1.0]
    ]
    phased = []
    for z in [0.3 + 0.4j, -0.25 + 0j, 0.8 - 0.6j, 0.6 + 0.8j]:
        value = exchange.at(z).exchange_hz
        assert table(z) == value
        phased.append([z.real, z.imag, value.real, value.imag])
    flux = FluxTuning(**FLUX, source="fit")
    flux_points = []
    for offset in [-0.5, -0.35, -0.15, 0.0, 0.15, 0.35, 0.5, 0.9]:
        frequency, anharmonicity = flux(offset)
        flux_points.append([offset, frequency, anharmonicity, flux.amplitude_for(frequency)])
    coupling_point_display = {
        "interpolated": repr(exchange.at(0.5)),
        "scalar": repr(
            CouplingPoint(
                {0: 5e9, 2: 5.2e9},
                {0: -200e6, 2: -0.0},
                0.25,
                {((0, 1), (1, 0)): 0.25, ((1, 1), (2, 0)): -1e-5},
            )
        ),
        "complex": repr(
            CouplingPoint(
                {0: complex(-0.0, -0.0), 2: 1e-5 - 2e-5j},
                {2: 2j},
                2e6 - 3e6j,
                {((0, 1), (1, 0)): 2e6 - 3e6j, ((1, 1), (2, 0)): complex(1e16, -float("nan"))},
            )
        ),
    }
    return {
        "amplitudes": amplitudes,
        "samples": samples,
        "source": source,
        "unit": unit,
        "display": [repr(table), repr(exchange)],
        "without_source": [
            repr(table.replace(source="")),
            repr(exchange.replace(source="")),
        ],
        "coupling_point_display": coupling_point_display,
        "real": real,
        "phased": phased,
        "system": system_case(),
        "flux": {"fields": FLUX, "display": repr(flux), "points": flux_points},
        "circuit": circuit_case(),
        "pair": pair_case(),
    }


if __name__ == "__main__":
    Path(__file__).with_name("tuning_curves.json").write_text(
        json.dumps(capture(), indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
