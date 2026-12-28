// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::system::{Frequency, ModelKind, PhysicalQudit, QuantumSystem, SystemModel};
use serde_json::{Value, json};

#[test]
fn logical_transition_tables_match_python() {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/system_model_spectra.json"
    ))
    .unwrap();
    for case in expected["transition_tables"].as_array().unwrap() {
        let system = QuantumSystem::from_dict(&case["system"]).unwrap();
        let (values, shape) = system.transition_frequencies_hz().unwrap();
        assert_eq!(json!(shape), case["shape"]);
        let expected = case["values"].as_array().unwrap();
        assert_eq!(values.len(), expected.len());
        for (value, target) in values.into_iter().zip(expected) {
            if let Some(target) = target.as_f64() {
                assert!((value - target).abs() <= 1e-12 * target.abs().max(1.0));
                if target == 0.0 {
                    assert!(!value.is_sign_negative());
                }
            } else {
                assert!(target.is_null() && value.is_nan());
            }
        }
    }
}

#[test]
fn model_spectra_match_python() {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/system_model_spectra.json"
    ))
    .unwrap();
    let source: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/systems/oscillator.system.json"
    ))
    .unwrap();
    let system = QuantumSystem::from_dict(&source).unwrap();
    let base = system.qudit(0).unwrap();
    let nonlinear = PhysicalQudit {
        frequency: Frequency::Absolute(5e9),
        anharmonicity_hz: Some(-250e6),
        ..base.clone()
    };
    let offset = PhysicalQudit {
        index: 2,
        frequency: Frequency::Offset(-125e6),
        anharmonicity_hz: Some(16e6),
        ..base.clone()
    };
    let no_anharmonicity = PhysicalQudit {
        frequency: Frequency::Absolute(5e9),
        anharmonicity_hz: None,
        ..base.clone()
    };
    for (kind, name) in [
        (ModelKind::Generic, "generic"),
        (ModelKind::Oscillator, "oscillator"),
        (ModelKind::Transmon, "transmon"),
    ] {
        let model = SystemModel::new(kind, BTreeMap::from([(2, 4)])).unwrap();
        check_levels(&expected["levels"][name], &model);
        for (qudit_name, qudit) in [
            ("nonlinear", &nonlinear),
            ("offset", &offset),
            ("no_anharmonicity", &no_anharmonicity),
        ] {
            for (index, levels) in [2, 4].into_iter().enumerate() {
                check_spectrum(
                    &expected["spectra"][name][qudit_name][index],
                    &model,
                    qudit,
                    levels,
                );
            }
        }
        if kind == ModelKind::Transmon {
            let own_carriers = PhysicalQudit {
                frequency: Frequency::OwnCarrier,
                ..no_anharmonicity.clone()
            };
            check_spectrum(
                &expected["spectra"][name]["own_carriers"][0],
                &model,
                &own_carriers,
                4,
            );
        }
    }

    for (name, source) in [
        (
            "cat",
            include_str!("../../../tests/parity/systems/cat-model.json"),
        ),
        (
            "atom",
            include_str!("../../../tests/parity/systems/neutral-atom.system.json"),
        ),
    ] {
        let source: Value = serde_json::from_str(source).unwrap();
        let system = QuantumSystem::from_dict(&source).unwrap();
        check_levels(&expected["levels"][name], system.model());
        for (index, levels) in [2, 4].into_iter().enumerate() {
            check_spectrum(
                &expected["spectra"][name]["system_qudit"][index],
                system.model(),
                system.qudit(0).unwrap(),
                levels,
            );
        }
    }

    let invalid = [BTreeMap::from([(-1, 2)]), BTreeMap::from([(2, 1)])];
    for (index, overrides) in invalid.into_iter().enumerate() {
        let error = SystemModel::new(ModelKind::Generic, overrides).unwrap_err();
        assert_eq!(
            error.problems()[0].message,
            expected["invalid_overrides"][index]
        );
    }
}

fn check_levels(expected: &Value, model: &SystemModel) {
    assert_eq!(json!(model.default_levels()), expected["default"]);
    assert_eq!(
        json!(SystemModel::DEFAULT_TRANSITION),
        expected["default_transition"]
    );
    assert_eq!(
        json!([0, 2, 99].map(|qudit| model.levels_of(qudit))),
        expected["by_qudit"],
    );
}

fn check_spectrum(expected: &Value, model: &SystemModel, qudit: &PhysicalQudit, levels: usize) {
    let energies = model.energies_hz(qudit, levels);
    let transitions = model.transitions_hz(qudit, levels);
    if let Some(message) = expected["error"].as_str() {
        assert_eq!(energies.unwrap_err().problems()[0].message, message);
        assert_eq!(transitions.unwrap_err().problems()[0].message, message);
        return;
    }
    assert_eq!(json!(energies.unwrap()), expected["energies_hz"]);
    assert_eq!(
        json!(transitions.unwrap().into_iter().collect::<Vec<_>>()),
        expected["transitions_hz"],
    );
    assert_eq!(
        json!(model.per_transition_carrier(qudit, levels)),
        expected["per_transition"],
    );
}
