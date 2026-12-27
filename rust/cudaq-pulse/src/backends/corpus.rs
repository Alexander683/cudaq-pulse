// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use serde_json::{Value, json};

use super::{Backend, BackendError, BackendValidator, FlatProgram, ValidationReport};
use crate::{
    BuildError, BuildResult, ClassicalAnswer, ClassicalArgument, ClassicalFunction, ClassicalType,
    CompileError, CompileOptions, ErrorKind, Kernel, LatencyMode, LoopMode, Target, compile,
    export::ExportOptions, kernel, system::QuantumSystem,
};

const CORPUS_STEP: u64 = 4;
const SHORTEST_PULSE: u128 = 16;

type RecordKernel = for<'a> fn(&'a Target, i64) -> BuildResult<Kernel<'a>>;
const CASES: [(&str, RecordKernel); 13] = [
    ("play", plays),
    ("readout", acquires),
    ("wait", waits),
    ("sync", syncs),
    ("loop", loops),
    ("call", calls),
    ("answer", answers),
    ("frame_update", frame_updates),
    ("branch", branch),
    ("answer_timeout", |target, s| timeouts(target, s, false)),
    ("timeout_function", |target, s| timeouts(target, s, true)),
    ("runtime", runtime),
    ("runtime_frequency", runtime_frequency),
];

#[kernel]
fn plays(s: i64) {
    let q = qudit(0)?;
    let r = qudit(1)?;
    let mut d = drive_line(&q)?;
    let mut e = drive_line(&r)?;
    drive(&mut d, gaussian(32 * s, 0.4, 8.0 * s as f64)?)?;
    drive(&mut e, square(16 * s, 0.1)?)?;
    shift_phase(d.tone(), 0.5)?;
    drive(&mut d, drag(32 * s, 0.2, 8.0 * s as f64, 0.3)?)?;
}

#[kernel]
fn acquires(s: i64) {
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    let mut ro = readout_line(&q)?;
    drive(&mut d, gaussian(32 * s, 0.5, 8.0 * s as f64)?)?;
    sync(&mut d, &mut ro)?;
    readout(&mut ro, square(120 * s, 0.05)?)?;
}

#[kernel]
fn waits(s: i64) {
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    let pulse = square(16 * s, 0.1)?;
    drive(&mut d, pulse)?;
    wait(&mut d, 100 * s)?;
    drive(&mut d, pulse)?;
}

#[kernel]
fn syncs(s: i64) {
    let q = qudit(0)?;
    let r = qudit(1)?;
    let mut d = drive_line(&q)?;
    let mut e = drive_line(&r)?;
    let mut ro = readout_line(&q)?;
    let pulse = square(16 * s, 0.1)?;
    drive(&mut d, gaussian(48 * s, 0.3, 12.0 * s as f64)?)?;
    drive(&mut e, pulse)?;
    sync(&mut d, &mut e, &mut ro)?;
    drive(&mut e, pulse)?;
    readout(&mut ro, square(80 * s, 0.05)?)?;
}

#[kernel]
fn loops(s: i64) -> BuildResult<()> {
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    let mut ro = readout_line(&q)?;
    let pulse = gaussian(16 * s, 0.2, 4.0 * s as f64)?;
    let probe = square(40 * s, 0.05)?;
    repeat(0..6, LoopMode::Recorded, {
        drive(&mut d, pulse)?;
        sync(&mut d, &mut ro)?;
        readout(&mut ro, probe)?;
        sync(&mut d, &mut ro)?;
    })
}

fn echo(timed: bool) -> ClassicalFunction {
    let mut echo = ClassicalFunction::new(if timed { "timed_echo" } else { "echo" }, 200.0);
    echo.args = vec![ClassicalType::Bits(1)];
    echo.results = vec![ClassicalType::Bits(1)];
    if timed {
        echo.mode = LatencyMode::Timeout(300.0);
    }
    echo
}

#[kernel]
fn calls(s: i64) {
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    let mut ro = readout_line(&q)?;
    let m = readout(&mut ro, square(80 * s, 0.05)?)?;
    submit_classical(&echo(false), &[ClassicalArgument::Measurements(&[m])])?;
    drive(&mut d, square(16 * s, 0.1)?)?;
}

#[kernel]
fn answers(s: i64) -> BuildResult<()> {
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    let mut ro = readout_line(&q)?;
    let m = readout(&mut ro, square(80 * s, 0.05)?)?;
    let mut call = submit_classical(&echo(false), &[ClassicalArgument::Measurements(&[m])])?;
    let reply = wait_classical(&mut call, None)?;
    let [ClassicalAnswer::Bit(answer)] = reply.answers.as_slice() else {
        return Err(BuildError::InvalidInput("echo returns one bit"));
    };
    if *answer {
        drive(&mut d, gaussian(32 * s, 0.5, 8.0 * s as f64)?)?;
    }
    Ok(())
}

#[kernel]
fn frame_updates(s: i64) {
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    drive(&mut d, gaussian(32 * s, 0.4, 8.0 * s as f64)?)?;
    shift_phase(d.tone(), 0.5)?;
    shift_frequency(d.tone(), 1.0e6)?;
}

#[kernel]
fn branch(s: i64) {
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    let mut ro = readout_line(&q)?;
    let pulse = gaussian(32 * s, 0.5, 8.0 * s as f64)?;
    drive(&mut d, pulse)?;
    sync(&mut d, &mut ro)?;
    let m = readout(&mut ro, square(80 * s, 0.05)?)?;
    sync(&mut d, &mut ro)?;
    if m {
        drive(&mut d, pulse)?;
    }
}

#[kernel]
fn timeouts(s: i64, timed: bool) -> BuildResult<()> {
    let q = qudit(0)?;
    let r = qudit(1)?;
    let mut d = drive_line(&q)?;
    let mut e = drive_line(&r)?;
    let mut a = readout_line(&q)?;
    let mut b = readout_line(&r)?;
    let pulse = gaussian(32 * s, 0.5, 8.0 * s as f64)?;
    let probe = square(80 * s, 0.05)?;
    let m = readout(&mut a, probe)?;
    let mut call = submit_classical(&echo(timed), &[ClassicalArgument::Measurements(&[m])])?;
    let reply = wait_classical(&mut call, (!timed).then_some(300.0))?;
    let (Some(in_time), [ClassicalAnswer::Bit(answer)]) = (reply.in_time, reply.answers.as_slice())
    else {
        return Err(BuildError::InvalidInput(
            "echo returns one bit and a timeout flag",
        ));
    };
    if in_time {
        drive(&mut e, pulse)?;
    }
    if *answer {
        drive(&mut d, pulse)?;
    }
    sync(&mut d, &mut e, &mut a, &mut b)?;
    readout(&mut a, probe)?;
    readout(&mut b, probe)?;
    Ok(())
}

#[kernel]
fn runtime(s: i64) -> BuildResult<()> {
    let mut gain = ClassicalFunction::new("gain", 200.0);
    gain.args = vec![ClassicalType::Bits(1)];
    gain.results = vec![ClassicalType::F64];
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    let mut ro = readout_line(&q)?;
    let m = readout(&mut ro, square(80 * s, 0.05)?)?;
    let mut call = submit_classical(&gain, &[ClassicalArgument::Measurements(&[m])])?;
    let reply = wait_classical(&mut call, None)?;
    let [ClassicalAnswer::Number(amp)] = reply.answers.as_slice() else {
        return Err(BuildError::InvalidInput("gain returns one amplitude"));
    };
    shift_phase(d.tone(), amp.clone())?;
    drive(&mut d, square(16 * s, amp.clone())?)?;
    Ok(())
}

#[kernel]
fn runtime_frequency(s: i64) -> BuildResult<()> {
    let mut retune = ClassicalFunction::new("retune", 200.0);
    retune.results = vec![ClassicalType::F64; 2];
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    let mut ro = readout_line(&q)?;
    let mut call = submit_classical(&retune, &[])?;
    let reply = wait_classical(&mut call, None)?;
    let [
        ClassicalAnswer::Number(detuning),
        ClassicalAnswer::Number(amp),
    ] = reply.answers.as_slice()
    else {
        return Err(BuildError::InvalidInput(
            "retune returns a detuning and an amplitude",
        ));
    };
    drive(&mut d, gaussian(32 * s, 2.0, 8.0 * s as f64)?)?;
    shift_frequency(d.tone(), detuning.clone())?;
    wait(&mut d, 200 * s)?;
    drive(&mut d, gaussian(32 * s, amp.clone(), 8.0 * s as f64)?)?;
    sync(&mut d, &mut ro)?;
    readout(&mut ro, square(80 * s, 0.05)?)?;
    Ok(())
}

#[kernel]
fn shared_readout(s: i64) {
    let q = qudit(0)?;
    let r = qudit(1)?;
    let mut a = readout_line(&q)?;
    let mut b = readout_line(&r)?;
    let probe = square(80 * s, 0.05)?;
    sync(&mut a, &mut b)?;
    readout(&mut a, probe)?;
    readout(&mut b, probe)?;
}

#[kernel]
fn parallel_pulses(s: i64, align_drives: bool) {
    let q = qudit(0)?;
    let r = qudit(1)?;
    let mut d = drive_line(&q)?;
    let mut e = drive_line(&r)?;
    let mut a = readout_line(&q)?;
    let mut b = readout_line(&r)?;
    let pulse = gaussian(32 * s, 0.5, 8.0 * s as f64)?;
    let probe = square(80 * s, 0.05)?;
    if align_drives {
        sync(&mut d, &mut e)?;
    }
    drive(&mut d, pulse)?;
    drive(&mut e, pulse)?;
    sync(&mut d, &mut e, &mut a, &mut b)?;
    readout(&mut a, probe)?;
    readout(&mut b, probe)?;
}

/// Generate the pulse conformance corpus for the supplied controller, then
/// check its flat exports against the artifact's timing readback.
///
/// With no override, use the backend's control system. The override is one
/// controller record in the quantum-system JSON format. Controller-limit
/// failures are reported as skips.
pub fn validate_flat(
    backend: &impl Backend,
    controller: Option<&Value>,
) -> Result<ValidationReport, BackendError> {
    let mut control = backend.control_system();
    if !control.is_object() {
        return Err(BackendError::Execution(
            "the validation control system must be a JSON object".into(),
        ));
    }
    if let Some(controller) = controller {
        control["controllers"] = json!([controller]);
    } else if control.get("controllers").is_none() || control["controllers"] == json!([]) {
        control["controllers"] = json!([{}]);
    }
    let base = &control["controllers"][0];
    let clock = base["clock_ghz"].as_f64().unwrap_or(1.0);
    let target = make_target(&control, clock, 1.5e8)?;
    let stretch = stretch(&target)?;
    let mut check = CorpusCheck {
        validator: BackendValidator::new(backend.name()),
        backend,
        probe_source: None,
    };
    for (name, record) in CASES {
        check.check(name, &target, record(&target, stretch), None)?;
    }

    let mut wired = base.clone();
    wired["readout_lines"] = feedline();
    let target = make_target(&json!({"controllers": [wired]}), clock, 1.5e8)?;
    check.check(
        "shared_line",
        &target,
        shared_readout(&target, stretch),
        None,
    )?;

    wired = base.clone();
    wired["drive_lines"] = feedline();
    if wired["readout_lines"].is_null() || wired["readout_lines"] == json!([]) {
        wired["readout_lines"] = json!([0, 1]);
    }
    for (name, spacing) in [
        ("shared_drive_line_two_tones", 1.5e8),
        ("shared_drive_line_one_tone", 0.0),
    ] {
        let target = make_target(&json!({"controllers": [wired]}), clock, spacing)?;
        check.check(name, &target, parallel_pulses(&target, stretch, true), None)?;
    }

    let target = split_target(base, clock)?;
    check.check(
        "several_controllers",
        &target,
        parallel_pulses(&target, stretch, false),
        Some(2),
    )?;
    check.finish()
}

fn execution_error(error: impl std::fmt::Display) -> BackendError {
    BackendError::Execution(error.to_string())
}

fn make_target(control: &Value, clock: f64, spacing: f64) -> Result<Target, BackendError> {
    let qudits = [0, 1].map(|index| {
        json!({
            "index": index,
            "frequency_hz": 5.0e9 + spacing * f64::from(index),
            "anharmonicity_hz": -2.5e8,
            "t1_us": 50.0,
            "t2_star_us": 30.0,
        })
    });
    QuantumSystem::from_dict(&json!({
        "format": "cudaq-pulse.system/1",
        "name": if spacing == 0.0 { "validation-one-frequency" } else { "validation" },
        "clock_ghz": clock,
        "qudits": qudits,
        "control_system": control,
    }))
    .and_then(|system| system.target())
    .map_err(execution_error)
}

fn stretch(target: &Target) -> Result<i64, BackendError> {
    let controller = &target.export_control_system()["controllers"][0];
    let ratio = &controller["clock_ratio"];
    let numerator = u128::from(ratio[0].as_u64().unwrap_or(1));
    let denominator = u128::from(ratio[1].as_u64().unwrap_or(1));
    let min_cycles = u128::from(
        controller["limits"]["min_pulse_cycles"]
            .as_u64()
            .unwrap_or(0),
    );
    let shortest = (min_cycles * denominator)
        .div_ceil(numerator)
        .div_ceil(SHORTEST_PULSE)
        .max(1);
    let grid = controller["grid_cycles"].as_u64().unwrap_or(1);
    let mut a = grid;
    let mut b = CORPUS_STEP;
    while b != 0 {
        (a, b) = (b, a % b);
    }
    let whole = u128::from(grid / a);
    let factor = shortest.div_ceil(whole) * whole;
    i64::try_from(factor)
        .ok()
        .filter(|factor| *factor <= i64::MAX / 200)
        .ok_or_else(|| BackendError::Execution("validation pulse lengths exceed i64 cycles".into()))
}

fn feedline() -> Value {
    json!([{"qudits": [0, 1], "max_concurrent_tones": 2}])
}

fn split_target(base: &Value, clock: f64) -> Result<Target, BackendError> {
    let mut first = base.clone();
    first["drive_lines"] = json!([0]);
    first["readout_lines"] = feedline();
    let mut second = base.clone();
    second["drive_lines"] = json!([1]);
    second["readout_lines"] = json!([]);
    let first = make_target(&json!({"controllers": [first]}), clock, 1.5e8)?;
    let second = make_target(&json!({"controllers": [second]}), clock, 1.5e8)?;
    let second_control = second.export_control_system();
    let mut document: Value =
        serde_json::from_str(&first.canonical_json()).map_err(execution_error)?;
    let control = &mut document["control_system"];

    let mut second_row = second_control["controllers"][0].clone();
    second_row["index"] = json!(1);
    let old_name = second_row["name"].as_str().unwrap_or("controllers[0]");
    second_row["name"] = json!(old_name.replacen("controllers[0]", "controllers[1]", 1));
    control["controllers"] = json!([control["controllers"][0], second_row]);
    control["reference_clock_ghz"] = json!(clock);
    control["line_owners"] = json!([
        {"controller": 0, "qudit": 0, "role": "drive"},
        {"controller": 1, "qudit": 1, "role": "drive"},
        {"controller": 0, "qudit": 0, "role": "readout"},
        {"controller": 0, "qudit": 1, "role": "readout"},
    ]);

    // These controllers are clones on the same reference clock. Their line
    // specifications above use the corpus wiring's zero propagation delays.
    let native_default = json!([1, 1, 1, 0, null, [], 0, false, false]);
    let mut native_controllers = [
        control["native"]["controllers"][0].clone(),
        second_control["native"]["controllers"][0].clone(),
    ];
    for row in &mut native_controllers {
        if row.is_null() {
            *row = native_default.clone();
        }
    }
    let mut program_limits = Vec::new();
    for (index, description) in [&control["native"], &second_control["native"]]
        .into_iter()
        .enumerate()
    {
        if let Some(limits) = description["program_limits"].as_array() {
            for limit in limits {
                let mut limit = limit.clone();
                limit[0] = json!(index);
                limit[2] = control["controllers"][index]["name"].clone();
                program_limits.push(limit);
            }
        }
    }
    control["native"] = json!({
        "controllers": native_controllers,
        "lines": [[false, 0, 0, 0, 0.0], [false, 1, 1, 0, 0.0], [true, 0, 0, 0, 0.0], [true, 1, 0, 0, 0.0]],
        "links": [],
        "program_limits": program_limits,
    });
    Target::from_json(document.to_string()).map_err(execution_error)
}

struct CorpusCheck<'a, B> {
    validator: BackendValidator,
    backend: &'a B,
    probe_source: Option<Value>,
}

impl<B: Backend> CorpusCheck<'_, B> {
    fn check(
        &mut self,
        name: &str,
        target: &Target,
        recorded: BuildResult<Kernel<'_>>,
        split: Option<usize>,
    ) -> Result<(), BackendError> {
        let kernel = recorded.map_err(execution_error)?;
        let result =
            compile(&kernel, &CompileOptions::default()).and_then(|compiled| compiled.lower(&[]));
        let scheduled = match result {
            Ok(scheduled) => scheduled,
            Err(error) if error.kind() == ErrorKind::ControllerLimit => {
                let violation = match &error {
                    CompileError::Native {
                        error: crate::Error::ControllerLimit { violations },
                        ..
                    } => violations
                        .first()
                        .map_or_else(|| error.to_string(), Clone::clone),
                    _ => error.to_string(),
                };
                self.validator.skip(
                    name,
                    format!("exceeds the controller's limits: {violation}"),
                );
                return Ok(());
            }
            Err(error) => return Err(execution_error(format!("{name}: {error}"))),
        };
        let system = if name == "shared_drive_line_one_tone" {
            "validation-one-frequency"
        } else {
            "validation"
        };
        let export = ExportOptions::new(system, target);
        for index in 0..split.unwrap_or(1) {
            let bytes = scheduled
                .export_v1(&export, split.map(|_| index))
                .map_err(execution_error)?;
            let value: Value =
                serde_json::from_slice(&bytes).map_err(BackendError::InvalidProgram)?;
            if split.is_none() && self.probe_source.is_none() {
                self.probe_source = Some(value.clone());
            }
            let program = FlatProgram::from_value(value)?;
            let name = split.map_or_else(|| name.to_owned(), |_| format!("{name}[{index}]"));
            self.validator
                .check_backend_program(self.backend, &name, &program);
        }
        Ok(())
    }

    fn finish(mut self) -> Result<ValidationReport, BackendError> {
        if let Some(mut source) = self.probe_source {
            let mut newer = source.clone();
            newer["format"] = json!("cudaq-pulse.controller/3");
            let program = serde_json::from_value(newer).map_err(BackendError::InvalidProgram)?;
            if let Some(events) = source["events"].as_array_mut()
                && let Some(mut extra) = events.last().cloned()
            {
                extra["kind"] = json!("forward_outcome");
                events.push(extra);
                let unsupported = FlatProgram::from_value(source)?;
                self.validator.check_probe(
                    "unsupported_event",
                    "'forward_outcome'",
                    self.backend.emit(&unsupported),
                );
            }
            self.validator.check_probe(
                "newer_format",
                "a format it does not read",
                self.backend.emit(&program),
            );
        }
        Ok(self.validator.finish())
    }
}
