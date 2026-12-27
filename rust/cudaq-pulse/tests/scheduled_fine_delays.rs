// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{CompileOptions, LineRole, Target, compile, kernel};
use serde_json::{Value, json};

#[kernel]
fn delayed_io() -> cudaq_pulse::BuildResult<()> {
    let q = qudit(0)?;
    let mut drive_line = drive_line(&q)?;
    let mut readout_line = readout_line(&q)?;
    drive(&mut drive_line, square(40, 0.01)?)?;
    readout(&mut readout_line, square(40, 0.02)?)?;
    Ok(())
}

#[test]
fn scheduled_fine_delays_match_python_for_drive_and_readout_lines() {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/scheduled_fine_delays.json"
    ))
    .unwrap();
    let base: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/named_multicontroller_lines.json"
    ))
    .unwrap();
    for (name, case) in fixture.as_object().unwrap() {
        let mut document = base["target"].clone();
        document["control_system"] = case["control_system"].clone();
        document["line_grids"] = case["line_grids"].clone();
        let target = Target::from_json(document.to_string()).unwrap();
        let scheduled = compile(&delayed_io(&target).unwrap(), &CompileOptions::default())
            .unwrap()
            .lower(&[])
            .unwrap();

        let delays = scheduled.fine_delays().map(|delays| {
            delays
                .into_iter()
                .map(|((role, carrier), ns)| {
                    let role = match role {
                        LineRole::Drive => "drive",
                        LineRole::Readout => "readout",
                    };
                    json!([role, carrier, ns])
                })
                .collect::<Vec<_>>()
        });
        assert_eq!(json!(delays), case["fine_delays"], "{name}");
    }
}
