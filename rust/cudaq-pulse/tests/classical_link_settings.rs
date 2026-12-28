// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::classical::{Link, LinkOptions};
use cudaq_pulse::system::QuantumSystem;
use serde_json::{Value, json};

#[test]
fn configured_classical_links_match_python() {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/classical_link_settings.json"
    ))
    .unwrap();
    let default = Link::new(LinkOptions::default()).unwrap();
    check_link(&default, &fixture["default"]);
    let explicit = Link::new(LinkOptions {
        fixed_ns: 6.5,
        bytes_per_ns: 1.25,
        feedback_ns: 1.0,
        slots: 3,
        slot_bytes: 96,
        controllers: Some(vec![0]),
        per_controller: true,
    })
    .unwrap();
    check_link(&explicit, &fixture["explicit"]);

    let mut system: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/systems/oscillator.system.json"
    ))
    .unwrap();
    system["control_system"] =
        json!({"controllers": [{}], "links": {"readback": fixture["record"]}});
    let system = QuantumSystem::from_dict(&system).unwrap();
    let loaded = system.classical_link("readback").unwrap().unwrap();
    assert_eq!(explicit, loaded);
    assert!(system.classical_link("missing").unwrap().is_none());

    for (field, options) in [
        (
            "fixed_ns",
            LinkOptions {
                fixed_ns: -0.5,
                ..LinkOptions::default()
            },
        ),
        (
            "bytes_per_ns",
            LinkOptions {
                bytes_per_ns: -1.0,
                ..LinkOptions::default()
            },
        ),
        (
            "feedback_ns",
            LinkOptions {
                feedback_ns: -0.25,
                ..LinkOptions::default()
            },
        ),
        (
            "slots",
            LinkOptions {
                slots: 0,
                ..LinkOptions::default()
            },
        ),
        (
            "slot_bytes",
            LinkOptions {
                slot_bytes: 24,
                ..LinkOptions::default()
            },
        ),
    ] {
        assert_eq!(
            Link::new(options).unwrap_err().to_string(),
            fixture["errors"][field]
        );
    }
}

fn check_link(link: &Link, expected: &Value) {
    let cost = &expected["cost"];
    assert_eq!(link.cost(), *cost);
    assert_eq!(json!(link.fixed_ns()), cost["fixed_ns"]);
    assert_eq!(json!(link.bytes_per_ns()), cost["bytes_per_ns"]);
    assert_eq!(json!(link.feedback_ns()), cost["feedback_ns"]);
    assert_eq!(json!(link.slots()), cost["slots"]);
    assert_eq!(json!(link.slot_bytes()), cost["slot_bytes"]);
    assert_eq!(
        link.per_controller(),
        cost["per_controller"].as_bool().unwrap_or(false)
    );
    assert_eq!(json!(link.controllers()), expected["controllers"]);
    assert_eq!(link.attribute(0.0, None), expected["plain"]);
    assert_eq!(
        link.attribute(0.625, Some("readback")),
        expected["with_uncertainty"]
    );
}
