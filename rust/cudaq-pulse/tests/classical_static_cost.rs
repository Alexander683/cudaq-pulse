// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

#![cfg(feature = "macros")]

use cudaq_pulse::{
    classical_cost,
    controller::{FunctionCost, OpClass},
};
use serde_json::{Value, json};

#[classical_cost(straight_cost)]
fn straight(x: f64, y: f64) -> f64 {
    let scale = 2.0 * 3.0;
    (x + y) * scale
}

#[classical_cost(bounded_branch_cost)]
fn bounded_branch(x: i64) -> i64 {
    let mut total = x;
    for index in 2..5 {
        if total > index {
            total += index;
        } else {
            total *= x + index;
        }
    }
    total
}

#[classical_cost(equal_branches_cost)]
fn equal_branches(x: i64) -> i64 {
    if x > 0 { x + 1 } else { x * 2 }
}

#[classical_cost(nested_ranges_cost)]
fn nested_ranges(x: i64) -> i64 {
    let mut total = x;
    for outer in -1..=0 {
        for inner in 1..=3 {
            total += outer + inner;
        }
    }
    total
}

fn assert_profile(actual: FunctionCost, expected: &Value) {
    let mut classes: Vec<_> = actual.uses.keys().map(|class| class.name()).collect();
    classes.sort_unstable();
    assert_eq!(json!(classes), expected["uses"]);
    assert!(
        actual
            .uses
            .values()
            .all(|where_| where_.starts_with(&actual.name))
    );
    for class in OpClass::ALL {
        if let Some(count) = actual.ops.get(class) {
            assert_eq!(
                Some(count),
                expected["ops"][class.name()].as_u64(),
                "{class}"
            );
        }
    }
    assert_eq!(actual.size, expected["size"].as_u64().unwrap());
    assert_eq!(
        actual.local_count,
        expected["local_count"].as_u64().unwrap()
    );
    assert_eq!(actual.loop_count, expected["loop_count"].as_u64().unwrap());
    assert_eq!(
        actual.iteration_count,
        expected["iteration_count"].as_u64().unwrap()
    );
    assert_eq!(
        actual.unrolled_size,
        expected["unrolled_size"].as_u64().unwrap()
    );
    assert!(actual.runs_on_processor());
}

#[test]
fn extracted_classical_cost_matches_equivalent_python() {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/classical_static_cost.json"
    ))
    .unwrap();
    for summary in [
        straight_cost(),
        bounded_branch_cost(),
        equal_branches_cost(),
        nested_ranges_cost(),
    ] {
        let expected = &fixture[&summary.name];
        assert_profile(summary, expected);
    }
    assert_eq!(straight(2.0, 3.0), 30.0);
    assert_eq!(bounded_branch(1), 16);
    assert_eq!(equal_branches(-2), -4);
    assert_eq!(nested_ranges(10), 19);
}
