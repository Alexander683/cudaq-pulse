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
}
