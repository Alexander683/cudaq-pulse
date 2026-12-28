// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::{
    Argument, BuildResult, CompileOptions, ControllerLimits, Error, LoadOptions, LoopMode, Param,
    Target,
    backends::{Backend, BackendError, FlatProgram},
    compile,
    compiler::ShotTimingOptions,
    controller::{Shot, ShotOptions, ShotTones, check},
    export::ExportOptions,
    kernel, load,
    system::QuantumSystem,
};
use serde::Deserialize;
use serde_json::{Value, json};

const TARGET: &str = include_str!("../../../tests/parity/targets/transmon_surface17.json");

#[derive(Deserialize)]
struct PythonSplit {
    checks: PythonChecks,
    starts: Vec<i64>,
    whole: Vec<(i64, i64)>,
    pieces: Vec<Vec<(i64, i64)>>,
    summary_programs: Vec<PythonSummaryProgram>,
    gap_ns: f64,
}

#[derive(Deserialize)]
struct PythonSummaryProgram {
    start_cycles: i64,
    duration_cycles: i64,
}

#[derive(Deserialize)]
struct PythonChecks {
    split: Vec<String>,
    whole: Vec<String>,
    split_with_stricter_memory: Vec<String>,
    split_with_looser_memory: Vec<String>,
}

fn python_reference() -> PythonSplit {
    serde_json::from_str(include_str!("../../../tests/parity/program_split.json")).unwrap()
}

fn target_with_budget(instructions: u64, programs: u64, supports: &[&str]) -> Target {
    let mut controller = json!({
        "drive_lines": [0],
        "max_line_instructions": {"drive": instructions},
        "shot": {
            "programs_per_shot": programs,
            "program_gap": 2000.0,
            "tones_across_programs": "continue",
        },
    });
    if !supports.is_empty() {
        controller["supports"] = json!(supports);
    }
    QuantumSystem::from_dict(&json!({
        "name": "split",
        "model": {"kind": "transmon"},
        "clock_ghz": 2.0,
        "qudits": [{
            "index": 0,
            "frequency_hz": 5.0e9,
            "anharmonicity_hz": -2.5e8,
            "t1_us": 30.0,
            "t2_star_us": 20.0,
        }],
        "control_system": {"controllers": [controller]},
    }))
    .unwrap()
    .target()
    .unwrap()
}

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
    let expected = python_reference();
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
    let split = full
        .with_program_cuts(&expected.starts[1..], &shot)
        .unwrap();
    assert_eq!(split.program_starts(), expected.starts);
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
    assert_eq!(stitched, expected.whole);
    let local: Vec<_> = split
        .programs()
        .iter()
        .map(|piece| plays(piece, &target, 0))
        .collect();
    assert_eq!(local, expected.pieces);
    let summary = split.summary().unwrap();
    assert_eq!(summary.programs.len(), expected.summary_programs.len());
    for (program, expected) in summary.programs.iter().zip(expected.summary_programs) {
        assert_eq!(program.start_cycles, expected.start_cycles);
        assert_eq!(program.duration_cycles, expected.duration_cycles);
    }
    let options = ShotTimingOptions::default();
    let difference = split.shot_duration(&options).unwrap().as_nanoseconds()
        - full.shot_duration(&options).unwrap().as_nanoseconds();
    assert_eq!(difference, expected.gap_ns);
}

#[test]
fn a_float_wait_refuses_automatic_program_splitting() {
    #[kernel]
    fn variable_rounds() -> BuildResult<()> {
        let q = qudit(0)?;
        let gap = Param::<f64>::new(0, "gap");
        let mut line = drive_line(&q)?;
        let wave = square(8, 0.1)?;
        repeat(0..6, LoopMode::Recorded, {
            drive(&mut line, wave)?;
            variable_wait(&mut line, gap.expr(), 8, Some(16))?;
        })
    }

    let target = target_with_budget(4, 3, &["play", "wait", "sync"]);
    let kernel = variable_rounds(&target).unwrap();
    let compiled = compile(&kernel, &CompileOptions::default()).unwrap();
    let result = compiled.lower(&[Argument::Float(8.0)]);
    let error = match result {
        Err(error) => error.to_string(),
        Ok(_) => panic!("a float wait unexpectedly allowed a program split"),
    };
    assert!(
        error.contains("a wait's length is a float value"),
        "{error}"
    );
}

#[test]
fn undersized_line_splits_on_legal_round_boundaries() {
    let expected = python_reference();
    let target = target_with_budget(4, 3, &["play", "wait", "sync"]);
    let kernel = rounds(&target).unwrap();
    let result = compile(&kernel, &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap();
    assert_eq!(result.program_starts(), expected.starts);
    let checked = check(&result, None).unwrap();
    assert_eq!(checked.violations, expected.checks.split);
    assert_eq!(checked.violation_count, 0);
    for (samples, expected) in [
        (7, expected.checks.split_with_stricter_memory),
        (8, expected.checks.split_with_looser_memory),
    ] {
        let checked = check(
            &result,
            Some(&ControllerLimits {
                waveform_samples: Some(samples),
                ..ControllerLimits::default()
            }),
        )
        .unwrap();
        assert_eq!(checked.violation_count, expected.len() as u64);
        assert_eq!(checked.violations, expected);
    }

    let whole = compile(
        &kernel,
        &CompileOptions {
            check_program_limits: false,
            ..CompileOptions::default()
        },
    )
    .unwrap()
    .lower(&[])
    .unwrap();
    let checked = check(&whole, None).unwrap();
    assert_eq!(checked.violations, expected.checks.whole);
    assert_eq!(checked.violation_count, 1);
    assert_eq!(whole.program_starts(), [0]);
    let stitched = result
        .programs()
        .iter()
        .zip(result.program_starts())
        .flat_map(|(piece, &start)| plays(piece, &target, start))
        .collect::<Vec<_>>();
    assert_eq!(stitched, plays(&result, &target, 0));
}

#[test]
fn configured_check_refuses_unsupported_controller_wide_instruction_budget() {
    let target = target_with_budget(4, 3, &["play", "wait", "sync"]);
    let mut source: Value = serde_json::from_str(&target.canonical_json()).unwrap();
    source["control_system"]["controllers"][0]["limits"]["max_instructions"] = json!(1);
    let target = Target::from_json(source.to_string()).unwrap();
    let program = compile(
        &rounds(&target).unwrap(),
        &CompileOptions {
            check_program_limits: false,
            ..CompileOptions::default()
        },
    )
    .unwrap()
    .lower(&[])
    .unwrap();
    let result = check(&program, None);
    assert!(
        matches!(result, Err(Error::UnsupportedControllerReport(message))
        if message.contains("max_instructions"))
    );
    let overridden = check(&program, Some(&ControllerLimits::default())).unwrap();
    assert_eq!(overridden.violation_count, 0);
}

#[test]
fn an_insufficient_shot_budget_reports_the_line_and_round_demand() {
    let target = target_with_budget(4, 2, &["play", "wait", "sync"]);
    let kernel = rounds(&target).unwrap();
    let error = compile(&kernel, &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap_err();
    assert_eq!(error.kind(), cudaq_pulse::ErrorKind::ControllerLimit);
    let text = error.to_string();
    assert!(text.contains("at most 2 rounds fit"), "{text}");
    assert!(
        text.contains("it needs at least 3 programs, and one shot runs 2"),
        "{text}"
    );
}

struct TwoInstructionsPerDrive;

impl Backend for TwoInstructionsPerDrive {
    type Artifact = ();
    type Output = ();

    fn name(&self) -> &str {
        "two-instructions-per-drive"
    }

    fn control_system(&self) -> Value {
        json!({})
    }

    fn emit(&self, _: &FlatProgram) -> Result<(), BackendError> {
        unreachable!("the splitter does not emit hardware instructions")
    }

    fn run(&self, _: &(), _: usize) -> Result<(), BackendError> {
        unreachable!("the splitter does not run hardware")
    }

    fn count_instructions(
        &self,
        program: &FlatProgram,
    ) -> Result<Option<BTreeMap<i64, u64>>, BackendError> {
        let mut counts = BTreeMap::new();
        for event in &program.events {
            if event.kind == "drive"
                && let Some(line) = event.line
            {
                *counts.entry(line).or_default() += 2;
            }
        }
        Ok(Some(counts))
    }
}

#[test]
fn backend_native_budget_drives_the_split_search() {
    // With native retained loop instruction counts the original program fits.
    let target = target_with_budget(4, 3, &[]);
    let kernel = rounds(&target).unwrap();
    let compiled = compile(&kernel, &CompileOptions::default()).unwrap();
    assert_eq!(compiled.lower(&[]).unwrap().program_starts(), [0]);
    let split = compiled
        .lower_placed_with_backend(&[], &[], 0, &TwoInstructionsPerDrive)
        .unwrap();
    assert_eq!(split.program_starts(), [0, 32, 64]);
}

#[test]
fn loaded_timing_can_be_split_without_rescheduling() {
    let mlir = br#"module {
      func.func @shot(%q: !pulse.qudit) attributes {
          pulse.schedule_state = #pulse.schedule_state<timed>} {
        %d, %t = pulse.get_drive_line %q : (!pulse.qudit) -> (!pulse.drive_line, !pulse.tone)
        %duration = arith.constant 16 : i64
        %amplitude = arith.constant 0.1 : f64
        %zero = arith.constant 0.0 : f64
        %wave = pulse.square %duration, %amplitude, %zero : i64, f64, f64 -> !pulse.waveform
        %d1, %t1 = pulse.drive %d, %wave, %t <{duration_cycles = 16 : i64, start_cycles = 0 : i64}> :
            !pulse.drive_line, !pulse.waveform, !pulse.tone -> !pulse.drive_line, !pulse.tone
        %d2, %t2 = pulse.drive %d1, %wave, %t1 <{duration_cycles = 16 : i64, start_cycles = 24 : i64}> :
            !pulse.drive_line, !pulse.waveform, !pulse.tone -> !pulse.drive_line, !pulse.tone
        return
      }
    }"#;
    let target = target_with_budget(1, 2, &[]);
    let loaded = load(
        mlir,
        &target,
        &[0],
        &LoadOptions::new("shot", target.clock_ghz(), 1),
    )
    .unwrap();
    assert_eq!(loaded.program_starts(), [0, 16]);
    let pieces = loaded
        .programs()
        .iter()
        .zip(loaded.program_starts())
        .flat_map(|(piece, &start)| plays(piece, &target, start))
        .collect::<Vec<_>>();
    assert_eq!(pieces, [(0, 16), (24, 16)]);
}
