// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{BuildResult, Param, Target, kernel};
use serde::Deserialize;
use std::collections::BTreeMap;

#[kernel(signature = FIXED_SIGNATURE)]
fn fixed(q: i64, duration: i64) -> BuildResult<()> {
    let carrier = qudit(q)?;
    let mut line = drive_line(&carrier)?;
    let amplitude = Param::<f64>::new(0, "amplitude");
    drive(&mut line, square(duration, amplitude.expr())?)
}

#[kernel(signature = PLACED_SIGNATURE)]
fn placed(duration: i64) -> BuildResult<()> {
    let carrier = runtime_qudit(0)?;
    let mut line = drive_line(&carrier)?;
    let amplitude = Param::<f64>::new(0, "amplitude");
    drive(&mut line, square(duration, amplitude.expr())?)
}

#[derive(Deserialize)]
struct Signature {
    #[serde(rename = "static")]
    static_names: Vec<String>,
    runtime: Vec<String>,
    runtime_carriers: Vec<String>,
}

#[test]
fn static_arguments_and_runtime_slots_match_python() -> Result<(), Box<dyn std::error::Error>> {
    let expected: BTreeMap<String, Signature> =
        serde_json::from_str(include_str!("../../../tests/parity/kernel_signature.json"))?;
    let target = Target::from_json(include_str!(
        "../../../tests/parity/targets/transmon_surface17.json"
    ))?;
    for (name, static_names, recorded) in [
        ("fixed", FIXED_SIGNATURE, fixed(&target, 0, 40)?),
        ("placed", PLACED_SIGNATURE, placed(&target, 40)?),
    ] {
        let expected = &expected[name];
        let numeric = expected
            .runtime
            .iter()
            .filter(|name| !expected.runtime_carriers.contains(name))
            .map(String::as_str);
        assert!(
            static_names
                .iter()
                .copied()
                .eq(expected.static_names.iter().map(String::as_str)),
            "{name}"
        );
        assert!(recorded.runtime_parameter_names().eq(numeric), "{name}");
        assert_eq!(
            recorded.runtime_qudit_count() as usize,
            expected.runtime_carriers.len(),
            "{name}"
        );
    }
    Ok(())
}
