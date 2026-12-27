// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::backends::{
    BackendError, BackendValidator, FORMAT, FlatProgram, ValidationEvent, ValidationStatus,
};
use serde_json::{Value, json};

fn flat_program(events: Value, limits: Value) -> FlatProgram {
    FlatProgram::from_value(json!({
        "format": FORMAT,
        "clock_ghz": 1.0,
        "lines": [],
        "events": events,
        "limits": limits,
    }))
    .unwrap()
}

fn readback(kind: &str, start_cycles: i64, duration_cycles: Option<i64>) -> ValidationEvent {
    ValidationEvent {
        kind: kind.into(),
        line: 0,
        start_cycles,
        duration_cycles,
    }
}

#[test]
fn probes_require_an_incompatibility_error() {
    let mut validator = BackendValidator::new("test");
    validator.check_probe::<()>(
        "refused",
        "an unknown format",
        Err(BackendError::Incompatible("unknown format".into())),
    );
    validator.check_probe("accepted", "an unknown format", Ok(()));
    validator.check_probe::<()>(
        "execution_error",
        "an unknown format",
        Err(BackendError::Execution("bad instruction".into())),
    );
    let report = validator.finish();
    assert!(!report.ok());
    assert_eq!(report.rows()[0].status, ValidationStatus::Pass);
    assert_eq!(report.rows()[1].status, ValidationStatus::Fail);
    assert_eq!(report.rows()[2].status, ValidationStatus::Fail);
    assert_eq!(report.summary(), "backend 'test': 1 passed, 2 failed");
}

#[test]
fn an_all_refused_corpus_fails_even_with_a_passing_probe() {
    let program = flat_program(json!([]), Value::Null);
    let mut validator = BackendValidator::new("test");
    validator.check_probe::<()>(
        "probe",
        "an unknown format",
        Err(BackendError::Incompatible("unknown format".into())),
    );
    validator.check_program::<()>(
        "play",
        &program,
        Err(BackendError::Incompatible("no drive support".into())),
        |_| panic!("a refused artifact must never be read back"),
    );
    let report = validator.finish();
    assert!(!report.ok());
    assert_eq!(report.rows()[1].status, ValidationStatus::Refused);
    assert_eq!(
        report.rows()[2].to_string(),
        "FAIL corpus: the backend refused every program"
    );
}

#[test]
fn readback_checks_program_count_line_and_link_timing() {
    let program = flat_program(
        json!([
            {"index": 0, "kind": "drive", "line": 0, "start_cycles": 2, "duration_cycles": 2, "conditions": []},
            {"index": 1, "kind": "submit", "link": 0, "start_cycles": 8, "duration_cycles": 0, "conditions": []},
        ]),
        Value::Null,
    );
    let pulse = readback("play", 2, Some(2));
    let mut validator = BackendValidator::new("test");
    validator.check_program("count", &program, Ok(()), |_| Ok(Some(Vec::new())));
    validator.check_program("matched", &program, Ok(()), |_| {
        Ok(Some(vec![vec![readback("call", 8, None), pulse.clone()]]))
    });
    validator.check_program("timing", &program, Ok(()), |_| {
        Ok(Some(vec![vec![pulse, readback("call", 9, None)]]))
    });
    let report = validator.finish();
    assert_eq!(
        report.rows()[0].to_string(),
        "FAIL count: emitted 0 programs, expected 1"
    );
    assert_eq!(report.rows()[1].status, ValidationStatus::Pass);
    assert_eq!(
        report.rows()[2].to_string(),
        "FAIL timing: link 0: event 0 is a call at 9 cycles; the controller program has a call at 8"
    );
}

#[test]
fn limits_apply_to_emitted_pulse_count_and_spacing() {
    let events = json!([
        {"index": 0, "kind": "drive", "line": 0, "start_cycles": 0, "duration_cycles": 2, "conditions": []},
        {"index": 1, "kind": "drive", "line": 0, "start_cycles": 2, "duration_cycles": 2, "conditions": []},
    ]);
    let build = |supports, instruction_cycles| {
        flat_program(
            events.clone(),
            json!({
                "cycles_per_timestep": 1,
                "max_pulses": 1,
                "instruction_cycles": instruction_cycles,
                "supports": supports,
            }),
        )
    };
    let read = |_: &()| {
        Ok(Some(vec![vec![
            readback("play", 0, Some(2)),
            readback("play", 2, Some(2)),
        ]]))
    };
    let mut validator = BackendValidator::new("test");
    validator.check_program("resident", &build(vec!["drive"], 2), Ok(()), read);
    validator.check_program("spacing", &build(vec!["loop"], 4), Ok(()), read);
    validator.check_program("rolled", &build(vec!["loop"], 2), Ok(()), read);
    let report = validator.finish();
    assert_eq!(
        report.rows()[0].to_string(),
        "FAIL resident: emitted 2 pulses; the controller plays at most 1"
    );
    assert_eq!(
        report.rows()[1].to_string(),
        "FAIL spacing: line 0: two pulses start 2 cycles apart; the controller issues one per 4"
    );
    assert_eq!(report.rows()[2].status, ValidationStatus::Pass);
}
