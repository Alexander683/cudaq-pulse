// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::controller::{ProgramCut, Shot, ShotOptions, ShotTones};
use cudaq_pulse::system::QuantumSystem;
use serde_json::{Value, json};

fn system_with_shot(shot: Value) -> Value {
    json!({
        "format": "cudaq-pulse.system/1",
        "name": "shot_settings",
        "qudits": [{"index": 0, "frequency_hz": 5e9, "anharmonicity_hz": -2e8,
                    "t1_us": 0.0, "t2_star_us": 0.0}],
        "control_system": {"controllers": [{"shot": shot}]},
    })
}

#[test]
fn shot_settings_round_trip_the_python_controller_dictionary() {
    let settings = ShotOptions {
        overhead: 2000.0,
        result_transfer: 50.0,
        period: Some(1000.0),
        programs_per_shot: Some(3),
        program_gap: Some(0.0),
        tones_across_programs: Some(ShotTones::Restart),
        outcomes_across_programs: true,
        cut_at: ProgramCut::Idle,
    };
    let shot = Shot::new(settings.clone()).unwrap();
    let python = json!({
        "overhead": 2000.0, "result_transfer": 50.0, "period": 1000.0,
        "programs_per_shot": 3, "program_gap": 0.0, "tones_across_programs": "restart",
        "outcomes_across_programs": true, "cut_at": "idle",
    });
    assert_eq!(shot.as_dict(), python);
    assert_eq!(Shot::from_dict(&python).unwrap().options(), &settings);
    assert_eq!(Shot::default().as_dict(), json!({}));

    let system = QuantumSystem::from_dict(&system_with_shot(python.clone())).unwrap();
    assert_eq!(system.controller_shot(0).unwrap(), shot);
    assert_eq!(
        system.as_dict()["control_system"]["controllers"][0]["shot"],
        python
    );
    assert!(system.controller_shot(1).is_none());

    let ordinary = QuantumSystem::from_dict(&system_with_shot(json!({"overhead": 0}))).unwrap();
    assert!(ordinary.controller_shot(0).is_none());
    assert!(
        ordinary.as_dict()["control_system"]["controllers"][0]
            .get("shot")
            .is_none()
    );
    assert_eq!(
        system.target().unwrap().canonical_json(),
        ordinary.target().unwrap().canonical_json()
    );
}

#[test]
fn shot_settings_reject_invalid_controller_fields() {
    for shot in [
        json!([]),
        json!({"overhead": true}),
        json!({"result_transfer": -1.0}),
        json!({"period": 0.0}),
        json!({"program_gap": -1}),
        json!({"programs_per_shot": 0}),
        json!({"programs_per_shot": 1.5}),
        json!({"tones_across_programs": "preserve"}),
        json!({"cut_at": "end"}),
        json!({"outcomes_across_programs": 1}),
        json!({"extra": false}),
    ] {
        assert!(Shot::from_dict(&shot).is_err());
        let Err(error) = QuantumSystem::from_dict(&system_with_shot(shot)) else {
            panic!("system accepted invalid shot settings");
        };
        assert_eq!(
            error.problems()[0].path,
            "control_system.controllers[0].shot"
        );
    }
    assert!(
        Shot::new(ShotOptions {
            overhead: f64::NAN,
            ..Default::default()
        })
        .is_err()
    );
}

const LATE_ACQUISITION: &str = r#"
module attributes {pulse.param_names = ["thr"]} {
  func.func @main(%thr: f64, %q: !pulse.qudit)
      attributes {pulse.schedule_state = #pulse.schedule_state<timed>} {
    %r, %rt = pulse.get_readout_line %q : (!pulse.qudit) -> (!pulse.readout_line, !pulse.tone)
    %n = arith.constant 16 : i64
    %off = arith.constant 20 : i64
    %length = arith.constant 8 : i64
    %tail = arith.constant 2 : i64
    %a = arith.constant 0.1 : f64
    %z = arith.constant 0.0 : f64
    %one = arith.constant 1.0 : f64
    %w = pulse.square %n, %a, %z : i64, f64, f64 -> !pulse.waveform
    %r1, %rt1, %p = pulse.probe %r, %w, %rt <{duration_cycles = 16 : i64, start_cycles = 0 : i64}>
        : !pulse.readout_line, !pulse.waveform, !pulse.tone
        -> !pulse.readout_line, !pulse.tone, !pulse.probe
    %wt = pulse.square %length, %one, %z : i64, f64, f64 -> !pulse.waveform
    %m = pulse.acquire %p, %off, %wt, levels(%z, %z, %thr, %one, %z, %z)
        : i64 -> !pulse.measurement
    %held = pulse.duration_from_int %tail : (i64) -> !pulse.duration
    %r2 = pulse.wait %r1, %held <{duration_cycles = 2 : i64, start_cycles = 16 : i64}>
        : (!pulse.readout_line, !pulse.duration) -> !pulse.readout_line
    return
  }
}
"#;

fn acquisition_target(stop: u64) -> cudaq_pulse::Target {
    let mut source = system_with_shot(json!({}));
    source["control_system"]["controllers"][0] = json!({
        "drive_lines": [0],
        "readout_lines": [0],
        "acquisition_stop_dead_cycles": stop,
    });
    QuantumSystem::from_dict(&source).unwrap().target().unwrap()
}

#[test]
fn acquisition_stop_cycles_follow_the_last_window_as_in_python() {
    use cudaq_pulse::{AcquisitionWindow, LoadOptions, LoadValue, Target, load};

    let stopped = acquisition_target(6);
    let base = acquisition_target(0);
    assert_eq!(stopped.canonical_json(), base.canonical_json());
    let restored = Target::from_json(stopped.canonical_json()).unwrap();
    for (target, expected) in [(&base, 28), (&stopped, 34), (&restored, 28)] {
        let mut options = LoadOptions::new("main", target.clock_ghz(), 1);
        options.values = &[("thr", LoadValue::Float(0.002))];
        let scheduled = load(LATE_ACQUISITION.as_bytes(), target, &[0], &options).unwrap();
        assert_eq!(scheduled.duration_cycles().unwrap(), 18);
        assert_eq!(
            scheduled.acquisition_windows().unwrap(),
            [AcquisitionWindow {
                qudit: Some(0),
                end_cycles: 28,
                rounds: vec![],
            }]
        );
        assert_eq!(scheduled.acquisition_end_cycles().unwrap(), Some(expected));
    }
}

#[test]
fn acquisition_timing_keeps_the_rounds_of_a_large_loop() {
    use cudaq_pulse::{AcquisitionRound, CompileOptions, LoopMode, compile};

    #[cudaq_pulse::kernel]
    fn acquire_rounds(rounds: i64) -> cudaq_pulse::BuildResult<()> {
        let qudit = qudit(0)?;
        let mut line = readout_line(&qudit)?;
        repeat(0..rounds, LoopMode::Recorded, {
            let signal = probe(&mut line, square(16, 0.1)?)?;
            acquire(
                signal,
                square(8, 1.0)?,
                4,
                &[[0.0, 0.0, 0.002], [1.0, 0.0, 0.0]],
            )?;
        })
    }

    let target = acquisition_target(6);
    let rounds = 1_000_000;
    let kernel = acquire_rounds(&target, rounds).unwrap();
    let scheduled = compile(&kernel, &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap();
    let windows = scheduled.acquisition_windows().unwrap();
    let [window] = windows.as_slice() else {
        panic!("expected one window for all rounds, got {windows:?}");
    };
    assert_eq!(window.qudit, Some(0));
    assert_eq!(window.end_cycles, 12);
    assert_eq!(
        window.rounds,
        [AcquisitionRound {
            trips: rounds,
            shift_cycles: Some(16)
        }]
    );
    assert_eq!(
        scheduled.acquisition_end_cycles().unwrap(),
        Some(16 * rounds + 2)
    );

    let kernel = acquire_rounds(&target, 0).unwrap();
    let empty = compile(&kernel, &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap();
    assert_eq!(empty.acquisition_end_cycles().unwrap(), None);
}
