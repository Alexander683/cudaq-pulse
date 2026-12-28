// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

#![cfg(feature = "macros")]

use std::{cell::Cell, collections::BTreeMap};

use cudaq_pulse::backends::{
    Backend, BackendError, FORMAT, FlatProgram, ResultReadyCycles, STRUCTURED_FORMAT,
};
use cudaq_pulse::export::ExportOptions;
use cudaq_pulse::system::QuantumSystem;
use cudaq_pulse::{
    Argument, CompileOptions, ErrorKind, LoopMode, Param, Schedule, compile, kernel,
};
use serde_json::{Value, json};

struct Station {
    format: &'static str,
    both_formats: bool,
    asked: Cell<usize>,
    invalid: bool,
}

fn flatten<'a>(value: &'a Value, rows: &mut Vec<&'a Value>) {
    if let Some(events) = value.as_array() {
        for event in events {
            rows.push(event);
            flatten(&event["body"], rows);
        }
    }
}

impl Backend for Station {
    type Artifact = ();
    type Output = ();

    fn name(&self) -> &str {
        "ready"
    }

    fn control_system(&self) -> Value {
        json!({"controllers": [{"drive_lines": [0, 1], "readout_lines": [0]}]})
    }

    fn formats(&self) -> &[&str] {
        if self.both_formats {
            &[STRUCTURED_FORMAT, FORMAT]
        } else {
            std::slice::from_ref(&self.format)
        }
    }

    fn emit(&self, _: &FlatProgram) -> Result<(), BackendError> {
        panic!("timing checks should not emit")
    }

    fn run(&self, _: &(), _: usize) -> Result<(), BackendError> {
        panic!("timing checks should not run the instrument")
    }

    fn result_ready_cycles(
        &self,
        program: &Value,
    ) -> Result<Option<ResultReadyCycles>, BackendError> {
        self.asked.set(self.asked.get() + 1);
        assert_eq!(program["format"], self.format);
        let mut times = BTreeMap::new();
        let mut events = Vec::new();
        flatten(&program["events"], &mut events);
        for (position, readout) in events.into_iter().enumerate() {
            if readout["kind"] != "readout" {
                continue;
            }
            let readout_id = readout["index"].as_i64().unwrap_or(position as i64);
            let end = readout["start_cycles"].as_i64().unwrap()
                + readout["duration_cycles"].as_i64().unwrap();
            for line in program["lines"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|line| line["role"] == "drive")
            {
                let qudit = line["qudit"]
                    .as_i64()
                    .or_else(|| line["qudits"][0].as_i64())
                    .unwrap();
                let wait = if qudit == 0 { 100 } else { 300 };
                let readout_id = if self.invalid { -1 } else { readout_id };
                times.insert((readout_id, line["line"].as_i64().unwrap()), end + wait);
            }
        }
        Ok(Some(times))
    }
}

#[kernel]
fn reset_with_amplitude() {
    let [first, second] = [qudit(0)?, qudit(1)?];
    let mut da = drive_line(&first)?;
    let mut db = drive_line(&second)?;
    let mut ra = readout_line(&first)?;
    let bit = readout(&mut ra, square(100, 0.1)?)?;
    sync(&mut ra, &mut da, &mut db)?;
    let amplitude = Param::<f64>::new(0, "amp");
    if bit {
        drive(&mut da, square(20, &amplitude)?)?;
        drive(&mut db, square(20, &amplitude)?)?;
    }
}

#[kernel]
fn repeated_reset() {
    let first = qudit(0)?;
    let mut drive = drive_line(&first)?;
    let mut measure = readout_line(&first)?;
    repeat(0..3, LoopMode::Recorded, {
        let bit = readout(&mut measure, square(100, 0.1)?)?;
        sync(&mut measure, &mut drive)?;
        if bit {
            drive(&mut drive, square(20, 0.2)?)?;
        }
        sync(&mut measure, &mut drive)?;
    })?;
}

#[kernel]
fn acquire_then_reset() {
    let q = qudit(0)?;
    let mut control = drive_line(&q)?;
    let mut acquisition = readout_line(&q)?;
    let shot = probe(&mut acquisition, square(100, 0.05)?)?;
    let bit = acquire(
        shot,
        square_complex(60, 1.0, 0.0)?,
        20,
        &[[0.0, 0.0, 0.5], [1.0, 0.0, 0.0]],
    )?;
    sync(&mut control, &mut acquisition)?;
    if bit {
        drive(&mut control, square(20, 0.2)?)?;
    }
}

fn target(control_system: Value) -> cudaq_pulse::Target {
    QuantumSystem::from_dict(&json!({
        "name": "readout timing",
        "clock_ghz": 2.0,
        "qudits": [
            {"index": 0, "frequency_hz": 5e9, "anharmonicity_hz": -2e8, "t1_us": 0.0, "t2_star_us": 0.0},
            {"index": 1, "frequency_hz": 5.1e9, "anharmonicity_hz": -2e8, "t1_us": 0.0, "t2_star_us": 0.0},
        ],
        "control_system": control_system,
    }))
    .unwrap()
    .target()
    .unwrap()
}

#[test]
fn backend_readouts_settle_each_branch_line_to_its_own_time() {
    for format in [FORMAT, STRUCTURED_FORMAT] {
        let backend = Station {
            format,
            both_formats: false,
            asked: Cell::default(),
            invalid: false,
        };
        let target = target(backend.control_system());
        let kernel = reset_with_amplitude(&target).unwrap();
        let options = CompileOptions {
            schedule: Schedule::Asap,
            backend_result_ready: true,
            ..CompileOptions::default()
        };
        let compiled = compile(&kernel, &options).unwrap();
        let args = [Argument::Float(0.2)];
        let unchanged = compiled.lower(&args).unwrap();
        let scheduled = compiled
            .lower_placed_with_backend(&args, &[], 0, &backend)
            .unwrap();
        assert_eq!(backend.asked.get(), 2);
        let options = ExportOptions::new("", &target);
        let bytes = scheduled.export_v1(&options, None).unwrap();
        let flat = FlatProgram::from_bytes(&bytes).unwrap();
        let readout = flat
            .events
            .iter()
            .find(|event| event.kind == "readout")
            .unwrap();
        let end = readout.start_cycles.unwrap() + readout.duration_cycles.unwrap();
        let starts: BTreeMap<_, _> = flat
            .events
            .iter()
            .filter(|event| event.kind == "drive")
            .map(|event| {
                let line = &flat.lines[event.line.unwrap() as usize];
                (line.qudit, event.start_cycles.unwrap() - end)
            })
            .collect();
        // These are the after-end delays from Python's test_each_branch_line_waits_its_own_time.
        assert_eq!(starts, BTreeMap::from([(0, 100), (1, 300)]));
        assert!(scheduled.duration_cycles().unwrap() > unchanged.duration_cycles().unwrap());
        assert_eq!(
            compiled.lower(&args).unwrap().duration_cycles().unwrap(),
            unchanged.duration_cycles().unwrap()
        );
    }
}

#[test]
fn backend_must_name_an_existing_readout() {
    let backend = Station {
        format: FORMAT,
        both_formats: false,
        asked: Cell::default(),
        invalid: true,
    };
    let target = target(backend.control_system());
    let kernel = reset_with_amplitude(&target).unwrap();
    let compiled = compile(
        &kernel,
        &CompileOptions {
            backend_result_ready: true,
            ..CompileOptions::default()
        },
    )
    .unwrap();
    let error = compiled
        .lower_placed_with_backend(&[Argument::Float(0.2)], &[], 0, &backend)
        .unwrap_err();
    assert_eq!(error.kind(), ErrorKind::InvalidValue);
    assert!(error.to_string().contains("event -1"));
}

#[test]
fn a_numbered_readout_in_a_retained_loop_delays_every_round() {
    let mut backend = Station {
        format: STRUCTURED_FORMAT,
        both_formats: false,
        asked: Cell::default(),
        invalid: false,
    };
    let target = target(backend.control_system());
    let kernel = repeated_reset(&target).unwrap();
    let compiled = compile(
        &kernel,
        &CompileOptions {
            schedule: Schedule::Asap,
            backend_result_ready: true,
            ..CompileOptions::default()
        },
    )
    .unwrap();
    for format in [STRUCTURED_FORMAT, FORMAT] {
        backend.format = format;
        let scheduled = compiled
            .lower_placed_with_backend(&[], &[], 0, &backend)
            .unwrap();
        let bytes = scheduled
            .export_v1(&ExportOptions::new("", &target), None)
            .unwrap();
        let flat = FlatProgram::from_bytes(&bytes).unwrap();
        let readouts: Vec<_> = flat
            .events
            .iter()
            .filter(|event| event.kind == "readout")
            .collect();
        let drives: Vec<_> = flat
            .events
            .iter()
            .filter(|event| event.kind == "drive")
            .collect();
        assert_eq!((readouts.len(), drives.len()), (3, 3));
        for (readout, drive) in readouts.into_iter().zip(drives) {
            let end = readout.start_cycles.unwrap() + readout.duration_cycles.unwrap();
            assert_eq!(drive.start_cycles.unwrap() - end, 100);
        }
    }
}

#[test]
fn backend_falls_back_to_flat_for_delayed_lines_and_skips_acquisitions() {
    let backend = Station {
        format: FORMAT,
        both_formats: true,
        asked: Cell::default(),
        invalid: false,
    };
    let mut controls = backend.control_system();
    controls["controllers"][0]["drive_lines"] = json!([{"qudit": 0, "delay_ns": 4.0}, 1]);
    let target = target(controls);
    let options = CompileOptions {
        schedule: Schedule::Asap,
        backend_result_ready: true,
        ..CompileOptions::default()
    };
    let compiled = compile(&reset_with_amplitude(&target).unwrap(), &options).unwrap();
    let scheduled = compiled
        .lower_placed_with_backend(&[Argument::Float(0.2)], &[], 0, &backend)
        .unwrap();
    assert!(backend.asked.get() >= 2);
    let document: Value = serde_json::from_slice(
        &scheduled
            .export_v1(&ExportOptions::new("", &target), None)
            .unwrap(),
    )
    .unwrap();
    let lines = document["lines"].as_array().unwrap();
    assert!(lines.iter().all(|line| line["fine_delay_ns"] == 0.0));
    let events = document["events"].as_array().unwrap();
    let readout = events
        .iter()
        .find(|event| event["kind"] == "readout")
        .unwrap();
    let end =
        readout["start_cycles"].as_i64().unwrap() + readout["duration_cycles"].as_i64().unwrap();
    let starts: BTreeMap<_, _> = events
        .iter()
        .filter(|event| event["kind"] == "drive")
        .map(|event| {
            let line = &lines[event["line"].as_u64().unwrap() as usize];
            (
                line["qudit"].as_i64().unwrap(),
                event["start_cycles"].as_i64().unwrap() - end,
            )
        })
        .collect();
    assert_eq!(starts, BTreeMap::from([(0, 108), (1, 300)]));

    backend.asked.set(0);
    let compiled = compile(&acquire_then_reset(&target).unwrap(), &options).unwrap();
    let plain = compiled.lower(&[]).unwrap();
    let scheduled = compiled
        .lower_placed_with_backend(&[], &[], 0, &backend)
        .unwrap();
    assert_eq!(backend.asked.get(), 0);
    assert_eq!(
        plain.duration_cycles().unwrap(),
        scheduled.duration_cycles().unwrap()
    );
}

#[test]
fn flat_export_preserves_fine_delays_of_drive_and_readout_lines() {
    let target = target(json!({"controllers": [{
        "drive_lines": [{"qudit": 0, "delay_ns": 0.125}, 1],
        "readout_lines": [{"qudit": 0, "delay_ns": 0.25}],
        "max_fine_delay_ns": 0.375,
    }]}));
    let scheduled = compile(
        &reset_with_amplitude(&target).unwrap(),
        &CompileOptions::default(),
    )
    .unwrap()
    .lower(&[Argument::Float(0.2)])
    .unwrap();
    let options = ExportOptions::new("", &target);
    let document: Value =
        serde_json::from_slice(&scheduled.export_v1(&options, None).unwrap()).unwrap();
    let lines = document["lines"].as_array().unwrap();
    let delays: BTreeMap<_, _> = lines
        .iter()
        .map(|line| {
            (
                (
                    line["role"].as_str().unwrap(),
                    line["qudit"].as_i64().unwrap(),
                ),
                line["fine_delay_ns"].as_f64().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        delays,
        BTreeMap::from([
            (("drive", 0), 0.125),
            (("drive", 1), 0.0),
            (("readout", 0), 0.25)
        ])
    );
    assert!(scheduled.export_v2(&options).is_err());
}
