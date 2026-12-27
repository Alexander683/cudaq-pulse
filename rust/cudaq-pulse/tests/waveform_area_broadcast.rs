// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

#![cfg(feature = "macros")]

use cudaq_pulse::{
    AreaEnvelope, AreaLength, BuildError, CompileOptions, Scheduled, compile,
    export::{ExportOptions, Waveform, sample_waveform},
    kernel,
    system::QuantumSystem,
};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
struct Fixture {
    system: Value,
    cases: Vec<Case>,
    expanded: Vec<Case>,
    rejected: String,
}

#[derive(Deserialize)]
struct Case {
    selected: i64,
    members: Vec<i64>,
    frequency_hz: f64,
    duration: i64,
    center_amplitude: f64,
}

#[kernel]
fn rotate_on_broadcast(selected: i64) {
    let a = qudit(0)?;
    let b = qudit(1)?;
    let chosen = qudit(selected)?;
    let mut line = broadcast_drive_line(&[b, a])?;
    let waveform = area_pulse_for_qudit(
        &line,
        &chosen,
        AreaEnvelope::Gaussian,
        AreaLength::Fixed(40.into()),
        2.0,
    )?;
    drive(&mut line, waveform)?;
}

#[kernel]
fn rotate_in_expanded_loop() {
    let a = qudit(0)?;
    let b = qudit(1)?;
    let mut line = broadcast_drive_line(&[a, b])?;
    let mut waveform = area_pulse_for_qudit(
        &line,
        &b,
        AreaEnvelope::Gaussian,
        AreaLength::Fixed(40.into()),
        2.0,
    )?;
    for _ in 0..3 {
        waveform = wf_neg(waveform)?;
        drive(&mut line, waveform)?;
    }
}

fn check_drives(
    program: &Scheduled,
    export: &ExportOptions<'_>,
    cases: &[Case],
) -> Result<(), Box<dyn std::error::Error>> {
    let document: Value = serde_json::from_slice(&program.export_v1(export, None)?)?;
    let drives: Vec<_> = document["events"]
        .as_array()
        .expect("controller events")
        .iter()
        .filter(|event| event["kind"] == "drive")
        .collect();
    assert_eq!(drives.len(), cases.len());
    for (event, case) in drives.into_iter().zip(cases) {
        assert_eq!(event["qudits"], json!(case.members));
        assert_eq!(event["frequency_hz"].as_f64(), Some(case.frequency_hz));
        assert_eq!(event["duration_cycles"].as_i64(), Some(case.duration));
        let waveform: Waveform = serde_json::from_value(event["waveform"].clone())?;
        let samples = sample_waveform(&waveform, case.duration, 1, 1)?;
        let amplitude = samples.re[case.duration as usize / 2];
        assert!(
            (amplitude - case.center_amplitude).abs() < 1e-12,
            "{amplitude}"
        );
    }
    Ok(())
}

#[test]
fn broadcast_area_calibration_uses_the_selected_member() -> Result<(), Box<dyn std::error::Error>> {
    let fixtures: Vec<Fixture> = serde_json::from_str(include_str!(
        "../../../tests/parity/waveform_area_broadcast.json"
    ))?;
    for fixture in fixtures {
        let system = QuantumSystem::from_dict(&fixture.system)?;
        let target = system.target()?;
        let export = ExportOptions::new(system.name(), &target);
        for case in fixture.cases {
            let kernel = rotate_on_broadcast(&target, case.selected)?;
            let program = compile(&kernel, &CompileOptions::default())?.lower(&[])?;
            check_drives(&program, &export, &[case])?;
        }
        let loop_kernel = rotate_in_expanded_loop(&target)?;
        let program = compile(&loop_kernel, &CompileOptions::default())?.lower(&[])?;
        check_drives(&program, &export, &fixture.expanded)?;
        assert_eq!(fixture.rejected, "wrong_argument");
        assert!(matches!(
            rotate_on_broadcast(&target, 2).err(),
            Some(BuildError::InvalidInput(message))
                if message.contains("does not reach the selected physical carrier")
        ));
    }
    Ok(())
}
