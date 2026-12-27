// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::system::QuantumSystem;
use serde_json::{Value, json};

const OSCILLATOR: &str = include_str!("../../../tests/parity/systems/oscillator.system.json");

#[test]
fn system_description_accessors_match_python() {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/system_description_metadata.json"
    ))
    .unwrap();
    for (name, source) in [
        ("oscillator.system.json", OSCILLATOR),
        (
            "offset.system.json",
            include_str!("../../../tests/parity/systems/offset.system.json"),
        ),
        (
            "neutral-atom.system.json",
            include_str!("../../../tests/parity/systems/neutral-atom.system.json"),
        ),
    ] {
        let source: Value = serde_json::from_str(source).unwrap();
        let system = QuantumSystem::from_dict(&source).unwrap();
        let want = &expected[name];
        let drive_scale: BTreeMap<_, _> = system
            .qudits()
            .keys()
            .map(|&index| (index, system.drive_amplitude_scale(index).unwrap()))
            .collect();
        let actual = json!({
            "attribution": system.attribution(),
            "frequency_frame": system.frequency_frame(),
            "anharmonicities": system.anharmonicities(),
            "t1_times": decay_values(system.t1_times()),
            "t2_times": decay_values(system.t2_times()),
            "t2_echo_times": decay_values(system.t2_echo_times()),
            "thermal_populations": system.thermal_populations(),
            "couplings": system.couplings().iter().map(|row| (row.qudits, row.strength_hz)).collect::<Vec<_>>(),
            "coupling_map": system.coupling_map(),
            "connectivity_graph": system.connectivity_graph(),
            "drive_scale": drive_scale,
        });
        for (field, value) in actual.as_object().unwrap() {
            assert_eq!(value, &want[field], "{name}.{field}");
        }
    }

    let mut source: Value = serde_json::from_str(OSCILLATOR).unwrap();
    let system = QuantumSystem::from_dict(&source).unwrap();
    assert_eq!(
        json!(system.require_coupling(0, 1).unwrap().qudits),
        expected["forward_coupling"]
    );
    assert_eq!(
        json!(system.require_coupling(1, 0).unwrap().qudits),
        expected["reverse_coupling"]
    );
    let atom_source = serde_json::from_str(include_str!(
        "../../../tests/parity/systems/neutral-atom.system.json"
    ))
    .unwrap();
    let atoms = QuantumSystem::from_dict(&atom_source).unwrap();
    assert_eq!(
        system.require_coupling(0, 0).unwrap_err().to_string(),
        expected["missing_coupling"],
    );
    assert_eq!(
        atoms.require_coupling(0, 1).unwrap_err().to_string(),
        expected["isolated_coupling"],
    );
    assert_eq!(
        system.drive_amplitude_scale(7).unwrap_err().to_string(),
        expected["missing_drive"],
    );

    source["qudits"][0]["drive"]
        .as_object_mut()
        .unwrap()
        .remove("amplitude_scale_rad_per_ns");
    let calibrated = QuantumSystem::from_dict(&source)
        .unwrap()
        .drive_amplitude_scale(0)
        .unwrap();
    let want = expected["calibrated_drive_scale"].as_f64().unwrap();
    assert!((calibrated - want).abs() <= 1e-12 * want.abs());
}

fn decay_values(values: BTreeMap<i64, &Value>) -> BTreeMap<i64, Value> {
    values
        .into_iter()
        .map(|(carrier, value)| {
            let normalized = if let Some(times) = value.as_object() {
                times
                    .iter()
                    .map(|(key, time)| (key.clone(), json!(time.as_f64().unwrap())))
                    .collect()
            } else {
                json!(value.as_f64())
            };
            (carrier, normalized)
        })
        .collect()
}
