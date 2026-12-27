// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::system::QuantumSystem;
use serde_json::{Value, json};

#[test]
fn attached_models_display_like_python() {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/system_model_display.json"
    ))
    .unwrap();
    let mut source: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/systems/oscillator.system.json"
    ))
    .unwrap();

    for kind in ["generic", "oscillator", "transmon"] {
        source["model"] = json!({"kind": kind});
        let name = format!("{kind} model");
        assert_model_display(&source, &expected, &name);

        source["model"]["levels"] = json!({"10": 2, "2": 4, "0": 5});
        assert_model_display(&source, &expected, &format!("{name} with levels"));
    }

    source.as_object_mut().unwrap().remove("model");
    assert_model_display(&source, &expected, "transmon model");
    source["model"] = Value::Null;
    assert_model_display(&source, &expected, "no model");

    let atoms: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/systems/neutral-atom.system.json"
    ))
    .unwrap();
    assert_model_display(&atoms, &expected, "neutral atom");

    let cats: Value =
        serde_json::from_str(include_str!("../../../tests/parity/systems/cat-model.json")).unwrap();
    assert_model_display(&cats, &expected, "cats with unequal photons");
}

fn assert_model_display(source: &Value, expected: &Value, name: &str) {
    let system = QuantumSystem::from_dict(source).unwrap_or_else(|error| panic!("{name}: {error}"));
    assert_eq!(
        system.model().to_string(),
        expected[name].as_str().unwrap(),
        "{name}",
    );
}
