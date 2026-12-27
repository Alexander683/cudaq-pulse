// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::controller::{
    FunctionCost, FunctionUsage, LimitExceeded, OpClass, OpCounts, StaticFunctionCost,
};
use serde_json::Value;

fn golden() -> Value {
    serde_json::from_str(include_str!(
        "../../../tests/parity/controller_record_display.json"
    ))
    .unwrap()
}

#[test]
fn function_cost_and_usage_display_matches_python() {
    let expected = golden();
    let folded = FunctionCost {
        name: "fold'µ".into(),
        ops: OpCounts::default()
            .replace(OpClass::Add, 4)
            .unwrap()
            .replace(OpClass::Branch, 2)
            .unwrap(),
        size: 9,
        local_count: 1,
        loop_count: 1,
        helpers: vec!["first_helper".into()],
        violations: vec![r#"unsupported "source""#.into()],
        iteration_count: 2,
        unrolled_size: 15,
        uses: BTreeMap::from([
            (OpClass::Add, "fold, line 3".into()),
            (OpClass::Branch, "fold, line 4".into()),
        ]),
    };
    let bare = FunctionCost {
        name: "bare".into(),
        ops: OpCounts::default(),
        size: 0,
        local_count: 0,
        loop_count: 0,
        helpers: Vec::new(),
        violations: Vec::new(),
        iteration_count: 0,
        unrolled_size: 0,
        uses: BTreeMap::new(),
    };
    assert_eq!(folded.to_string(), expected["function cost"]);
    assert_eq!(bare.to_string(), expected["empty function cost"]);

    let named = FunctionUsage {
        function: folded.name.clone(),
        link: 3,
        link_name: Some("host's wire".into()),
        controller: Some(0),
        calls_per_shot: 3,
        request_bytes: 36,
        answer_bytes: 32,
        max_latency_ns: Some(250.0),
        observed: None,
        static_cost: Some(StaticFunctionCost {
            cost: folded,
            op_count: 15,
            unrolled: true,
            state_bytes: 24,
            compute_cycles: 7,
            compute_ns: 1e-5,
        }),
    };
    let numbered = FunctionUsage {
        function: bare.name.clone(),
        link: 7,
        link_name: None,
        controller: None,
        calls_per_shot: 0,
        request_bytes: 24,
        answer_bytes: 24,
        max_latency_ns: Some(0.0),
        observed: None,
        static_cost: Some(StaticFunctionCost {
            cost: bare,
            op_count: 0,
            unrolled: false,
            state_bytes: 0,
            compute_cycles: 0,
            compute_ns: -0.0,
        }),
    };
    assert_eq!(named.to_string(), expected["named-link use"]);
    assert_eq!(numbered.to_string(), expected["numeric-link use"]);
}

#[test]
fn exceeded_limit_display_matches_python() {
    let expected = golden();
    let counts = LimitExceeded {
        location: "link 'station'@2".into(),
        limit: "slots".into(),
        value: 3.0,
        most: 1.0,
        unit: "slots".into(),
    };
    let latency = LimitExceeded {
        location: "fit__1".into(),
        limit: "max_latency_ns".into(),
        value: 0.12500001,
        most: -0.0,
        unit: "ns".into(),
    };
    assert_eq!(counts.to_string(), expected["count limit"]);
    assert_eq!(latency.to_string(), expected["latency limit"]);
}
