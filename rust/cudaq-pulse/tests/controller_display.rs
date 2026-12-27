// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::{
    controller::{
        ControllerUsage, LimitExceeded, LinkUsage, ProgramCut, Shot, ShotOptions, ShotTones,
    },
    exposure::QuditExposure,
};
use serde_json::Value;

#[test]
fn controller_link_limits_match_python() {
    let golden: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/controller_link_limits.json"
    ))
    .unwrap();
    for (name, case) in golden["cases"].as_object().unwrap() {
        let row = &case["link"];
        let usage = ControllerUsage {
            links: vec![LinkUsage {
                link: 7,
                name: row["link"].as_str().map(str::to_owned),
                controller: serde_json::from_value(row["controller"].clone()).unwrap(),
                calls_per_shot: serde_json::from_value(row["calls_per_shot"].clone()).unwrap(),
                busy_cycles: 0,
                peak_slots_used: row["peak_slots_used"].as_i64().unwrap(),
                slots: serde_json::from_value(row["slots"].clone()).unwrap(),
                largest_message_bytes: serde_json::from_value(row["largest_message_bytes"].clone())
                    .unwrap(),
                slot_bytes: serde_json::from_value(row["slot_bytes"].clone()).unwrap(),
                bytes_per_shot: serde_json::from_value(row["bytes_per_shot"].clone()).unwrap(),
                min_slack_cycles: None,
            }],
            ..Default::default()
        };
        let exceeded: Vec<_> = usage.link_limits_exceeded().collect();
        let expected = case["exceeded"].as_array().unwrap();
        assert_eq!(exceeded.len(), expected.len(), "{name}");
        for (limit, expected) in exceeded.iter().zip(expected) {
            assert_limit(limit, expected);
        }
    }
    assert_limit(
        &LimitExceeded {
            location: "fit__1".to_owned(),
            limit: "max_latency_ns".to_owned(),
            value: 4.25,
            most: 4.0,
            unit: "ns".to_owned(),
        },
        &golden["fractional"],
    );
}

fn assert_limit(limit: &LimitExceeded, expected: &Value) {
    assert_eq!(limit.location, expected["where"].as_str().unwrap());
    assert_eq!(limit.limit, expected["limit"].as_str().unwrap());
    assert_eq!(limit.value, expected["value"].as_f64().unwrap());
    assert_eq!(limit.most, expected["most"].as_f64().unwrap());
    assert_eq!(limit.unit, expected["unit"].as_str().unwrap());
    assert_eq!(limit.over(), expected["over"].as_f64().unwrap());
}

#[test]
fn controller_and_exposure_display_match_python() {
    let periodic = Shot::new(ShotOptions {
        overhead: 2000.0,
        result_transfer: 50.0,
        period: Some(1000.0),
        ..Default::default()
    })
    .unwrap();
    let continued = Shot::new(ShotOptions {
        programs_per_shot: Some(4),
        program_gap: Some(0.125),
        tones_across_programs: Some(ShotTones::Continue),
        ..Default::default()
    })
    .unwrap();
    let restarted = Shot::new(ShotOptions {
        overhead: 1e-5,
        result_transfer: -0.0,
        programs_per_shot: Some(3),
        program_gap: Some(0.0),
        tones_across_programs: Some(ShotTones::Restart),
        outcomes_across_programs: true,
        cut_at: ProgramCut::Idle,
        ..Default::default()
    })
    .unwrap();
    let outside = QuditExposure {
        qudit: 2,
        loop_index: None,
        rounds: 1,
        cycles: 90,
        drive_cycles: 20,
        readout_cycles: 0,
        idle_cycles: 70,
        exact: true,
        decay: 0.0,
        dephasing: 0.0,
        coupling_cycles: 0,
    };
    let coupled = QuditExposure {
        qudit: 2,
        loop_index: Some(0),
        rounds: 200,
        cycles: 48,
        drive_cycles: 7,
        readout_cycles: 24,
        idle_cycles: 12,
        exact: false,
        decay: 1e-5,
        dephasing: 2e-4,
        coupling_cycles: 5,
    };
    let actual = BTreeMap::from([
        ("default shot", Shot::default().to_string()),
        ("periodic shot", periodic.to_string()),
        ("split shot with continued tones", continued.to_string()),
        ("split shot with restarted tones", restarted.to_string()),
        ("outside loops", outside.to_string()),
        ("coupled in a loop", coupled.to_string()),
    ]);
    let expected: BTreeMap<&str, String> = serde_json::from_str(include_str!(
        "../../../tests/parity/controller_display.json"
    ))
    .unwrap();
    assert_eq!(
        actual.keys().collect::<Vec<_>>(),
        expected.keys().collect::<Vec<_>>()
    );
    for (case, observed) in actual {
        assert_eq!(observed, expected[case], "{case}");
    }
}
