// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::{
    simulation::Complex64,
    system::tuning::{CouplingPoint, ExchangeControl},
};
use serde::Deserialize;

#[derive(Deserialize)]
struct Oracle {
    amplitudes: Vec<f64>,
    samples: Vec<f64>,
    source: String,
    unit: String,
    coupling_point_display: BTreeMap<String, String>,
}

#[test]
fn coupling_point_display_matches_python() -> Result<(), Box<dyn std::error::Error>> {
    let oracle: Oracle =
        serde_json::from_str(include_str!("../../../tests/parity/tuning_curves.json"))?;
    let exchange = ExchangeControl::new(
        oracle.unit,
        oracle.amplitudes,
        oracle.samples,
        oracle.source,
    )?;
    let expected = oracle.coupling_point_display;
    assert_eq!(exchange.at(0.5)?.to_string(), expected["interpolated"]);

    let one_excitation = ([0, 1], [1, 0]);
    let two_excitations = ([1, 1], [2, 0]);
    let scalar = CouplingPoint {
        frequencies_hz: BTreeMap::from([(0, 5e9), (2, 5.2e9)]),
        anharmonicities_hz: BTreeMap::from([(0, -200e6), (2, -0.0)]),
        exchange_hz: 0.25,
        exchanges_hz: BTreeMap::from([(one_excitation, 0.25), (two_excitations, -1e-5)]),
    };
    assert_eq!(scalar.to_string(), expected["scalar"]);

    let strength = Complex64::new(2e6, -3e6);
    let complex = CouplingPoint {
        frequencies_hz: BTreeMap::from([
            (0, Complex64::new(-0.0, -0.0)),
            (2, Complex64::new(1e-5, -2e-5)),
        ]),
        anharmonicities_hz: BTreeMap::from([(2, Complex64::new(0.0, 2.0))]),
        exchange_hz: strength,
        exchanges_hz: BTreeMap::from([
            (one_excitation, strength),
            (two_excitations, Complex64::new(1e16, -f64::NAN)),
        ]),
    };
    assert_eq!(complex.to_string(), expected["complex"]);
    Ok(())
}
