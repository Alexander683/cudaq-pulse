// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::system::QuantumSystem;
use serde_json::{Value, json};

#[test]
fn quantum_system_display_uses_the_logical_layout() {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/system_model_display.json"
    ))
    .unwrap();
    let registered = QuantumSystem::from_spec("transmon_surface17").unwrap();
    assert_eq!(
        registered.to_string(),
        expected["registered system"].as_str().unwrap(),
    );
    let subset = QuantumSystem::from_dict(&json!({
        "format": "cudaq-pulse.system/1",
        "name": "lab Ω",
        "qudits": [
            {"index": 0, "frequency_hz": 5e9, "t1_us": 0.0, "t2_star_us": 0.0},
            {"index": 1, "frequency_hz": 5.2e9, "t1_us": 0.0, "t2_star_us": 0.0}
        ],
        "layout": [1],
        "clock_ghz": 1.25
    }))
    .unwrap();
    assert_eq!(
        subset.to_string(),
        expected["inline system with a subset of carriers"]
            .as_str()
            .unwrap(),
    );
    assert_eq!(subset.name(), "lab Ω");
    assert_eq!(subset.layout(), &[1]);
    assert_eq!(subset.qudits().len(), 2);
    assert_eq!(subset.clock_ghz(), 1.25);
    let qudits = [
        (
            "registered qudit handle",
            registered.qudit_handle(3).unwrap(),
        ),
        (
            "qudit handle in a subset layout",
            subset.qudit_handle(-1).unwrap(),
        ),
    ];
    for (case, qudit) in qudits {
        assert_eq!(
            qudit.to_string(),
            expected[case].as_str().unwrap(),
            "{case}"
        );
    }
}

#[test]
fn physical_qudit_display_matches_python_fields_and_calibrations() {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/system_model_display.json"
    ))
    .unwrap();
    let mut oscillator: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/systems/oscillator.system.json"
    ))
    .unwrap();
    oscillator["qudits"][0]["metadata"] = json!({
        "sample": [true, null, "lab's Ω", 0.0],
        "nested": {"error": false}
    });
    let atom = serde_json::from_str(include_str!(
        "../../../tests/parity/systems/neutral-atom.system.json"
    ))
    .unwrap();
    let offset = serde_json::from_str(include_str!(
        "../../../tests/parity/systems/offset.system.json"
    ))
    .unwrap();
    for (case, system) in [
        (
            "registered physical qudit",
            QuantumSystem::from_spec("transmon_surface17"),
        ),
        (
            "oscillator with transition decay",
            QuantumSystem::from_dict(&oscillator),
        ),
        ("physical qudit on a site", QuantumSystem::from_dict(&atom)),
        (
            "physical qudit with an offset",
            QuantumSystem::from_dict(&offset),
        ),
    ] {
        let system = system.unwrap();
        assert_eq!(
            system.qudit(0).unwrap().to_string(),
            expected[case].as_str().unwrap(),
            "{case}"
        );
    }
}
