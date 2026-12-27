// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::{CompileOptions, LineRole, Target, compile, compiler::ClockPlan, kernel};
use serde_json::{Value, json};

#[kernel]
fn use_clocks() -> cudaq_pulse::BuildResult<()> {
    let carrier = qudit(0)?;
    let mut output = drive_line(&carrier)?;
    let mut probe = readout_line(&carrier)?;
    drive(&mut output, square(40, 0.01)?)?;
    readout(&mut probe, square(40, 0.02)?)?;
    Ok(())
}

const ROLES: [(LineRole, &str); 2] = [(LineRole::Drive, "drive"), (LineRole::Readout, "readout")];

fn role_name(role: LineRole) -> &'static str {
    match role {
        LineRole::Drive => "drive",
        LineRole::Readout => "readout",
    }
}

fn snapshot(clocks: &ClockPlan<'_>) -> Value {
    let controllers = clocks.controllers();
    let skew: BTreeMap<_, _> = controllers
        .iter()
        .enumerate()
        .map(|(index, clock)| (clock.name().to_owned(), index as i64 + 2))
        .collect();
    let members: Vec<_> = controllers
        .iter()
        .map(|clock| {
            let own_cycles = [-5, -1, 0, 1, 5].map(|cycles| clock.own(cycles).unwrap());
            json!({
                "name": clock.name(), "clock_ghz": clock.clock_ghz(),
                "ratio": clock.ratio(), "grid_cycles": clock.grid_cycles(),
                "own_cycles": own_cycles,
            })
        })
        .collect();
    let mut placements = Vec::new();
    for (role, name) in ROLES {
        for qudit in [-1, 0, 1, 2] {
            placements.push(json!([
                name,
                qudit,
                clocks.controller_of(role, qudit).name(),
                clocks.grid_of(role, qudit),
            ]));
        }
    }
    let owners = clocks.owners().map(|owners| {
        owners
            .iter()
            .map(|(&(role, qudit), &owner)| json!([role_name(role), qudit, owner]))
            .collect::<Vec<_>>()
    });
    json!({
        "program_ghz": clocks.program_ghz(),
        "reference_clock_ghz": clocks.reference_clock_ghz(),
        "readout_latency_cycles": clocks.readout_latency_cycles(),
        "lcm": clocks.lcm(),
        "controllers": members,
        "owners": owners,
        "placements": placements,
        "uncertainty": clocks.start_uncertainty_ns(None),
        "skewed_uncertainty": clocks.start_uncertainty_ns(Some(&skew)),
        "budget": clocks.budget_uncertainty_ns(
            controllers[0].name(), controllers.last().unwrap().name(), Some(&skew)
        ),
    })
}

#[test]
fn scheduled_clock_plans_match_python_targets() {
    let fixture: Value =
        serde_json::from_str(include_str!("../../../tests/parity/scheduled_clocks.json")).unwrap();
    let base: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/named_multicontroller_lines.json"
    ))
    .unwrap();
    for (name, case) in fixture.as_object().unwrap() {
        let mut document = base["target"].clone();
        document["control_system"] = case["control_system"].clone();
        document["line_grids"] = case["line_grids"].clone();
        let target = Target::from_json(document.to_string()).unwrap();
        let scheduled = compile(&use_clocks(&target).unwrap(), &CompileOptions::default())
            .unwrap()
            .lower(&[])
            .unwrap();
        let clocks = scheduled.clocks().unwrap();
        assert_eq!(
            clocks.as_ref().map_or(Value::Null, snapshot),
            case["clocks"],
            "{name}"
        );

        if let Some(clocks) = clocks {
            for (role, name) in ROLES {
                for qudit in [0, 1] {
                    let grid = clocks.line_grid(role, qudit).unwrap();
                    let expected = case["line_grids"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|row| {
                            row["role"].as_str() == Some(name)
                                && row["qudit"].as_i64() == Some(qudit)
                        })
                        .unwrap();
                    assert_eq!(json!(grid.grid_cycles), expected["grid_cycles"]);
                    assert_eq!(json!(grid.sample_rate), expected["sample_rate"]);
                }
            }
        }
    }
}
