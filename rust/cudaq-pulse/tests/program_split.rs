// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    BuildResult, CompileOptions, LoopMode, Target, compile,
    compiler::ShotTimingOptions,
    controller::{Shot, ShotOptions, ShotTones},
    export::ExportOptions,
    kernel,
};
use serde_json::{Value, json};

const TARGET: &str = include_str!("../../../tests/parity/targets/transmon_surface17.json");

#[kernel]
fn rounds() -> BuildResult<()> {
    let q = qudit(0)?;
    let mut line = drive_line(&q)?;
    let wave = square(8, 0.1)?;
    repeat(0..6, LoopMode::Recorded, {
        drive(&mut line, wave)?;
        wait(&mut line, 8)?;
    })
}

fn plays(program: &cudaq_pulse::Scheduled, target: &Target, shift: i64) -> Vec<(i64, i64)> {
    let bytes = program
        .export_v1(&ExportOptions::new("split", target), None)
        .unwrap();
    let program: Value = serde_json::from_slice(&bytes).unwrap();
    program["events"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|event| event["kind"] == "drive")
        .map(|event| {
            (
                event["start_cycles"].as_i64().unwrap() + shift,
                event["duration_cycles"].as_i64().unwrap(),
            )
        })
        .collect()
}

#[test]
fn windows_keep_the_original_schedule_and_include_the_shot_gap() {
    let target = Target::from_json(TARGET).unwrap();
    let kernel = rounds(&target).unwrap();
    let full = compile(&kernel, &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap();
    let shot = Shot::new(ShotOptions {
        program_gap: Some(2000.0),
        programs_per_shot: Some(3),
        tones_across_programs: Some(ShotTones::Continue),
        ..ShotOptions::default()
    })
    .unwrap();
    assert_eq!(full.program_starts(), [0]);
    assert_eq!(full.programs().len(), 1);
    assert!(full.with_program_cuts(&[4], &shot).is_err());
    let split = full.with_program_cuts(&[32, 64], &shot).unwrap();
    assert_eq!(split.program_starts(), [0, 32, 64]);
    let stitched = split
        .programs()
        .iter()
        .zip(split.program_starts())
        .flat_map(|(piece, &start)| {
            assert_eq!(piece.program_starts(), [0]);
            plays(piece, &target, start)
        })
        .collect::<Vec<_>>();
    assert_eq!(stitched, plays(&full, &target, 0));
    let options = ShotTimingOptions::default();
    let difference = split.shot_duration(&options).unwrap().as_nanoseconds()
        - full.shot_duration(&options).unwrap().as_nanoseconds();
    assert_eq!(difference, 4000.0);
}

#[test]
fn undersized_line_splits_on_legal_round_boundaries() {
    let mut record: Value = serde_json::from_str(TARGET).unwrap();
    let controller = &mut record["control_system"]["controllers"][0];
    controller["limits"]["supports"] = json!(["drive", "wait", "sync"]);
    controller["limits"]["max_line_instructions"] = json!({"drive": 4});
    controller["shot"] =
        json!({"programs_per_shot": 3, "program_gap": 2000.0, "tones_across_programs": "continue"});
    let target = Target::from_json(record.to_string()).unwrap();
    let kernel = rounds(&target).unwrap();
    let result = compile(&kernel, &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap();
    assert_eq!(result.program_starts(), [0, 32, 64]);
    let stitched = result
        .programs()
        .iter()
        .zip(result.program_starts())
        .flat_map(|(piece, &start)| plays(piece, &target, start))
        .collect::<Vec<_>>();
    assert_eq!(stitched, plays(&result, &target, 0));
}
