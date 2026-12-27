// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    CompileOptions, Detail, DetailCondition, DetailEvent, DetailExpression, PulseKind, Target,
    compile, kernel,
};

fn target() -> Target {
    Target::from_json(include_str!(
        "../../../tests/parity/targets/transmon_surface17.json"
    ))
    .unwrap()
}

#[test]
fn wait_and_tone_change_match_the_python_detail_example() {
    #[kernel]
    fn timeline() {
        let q = qudit(0)?;
        let mut d = drive_line(&q)?;
        let mut r = readout_line(&q)?;
        drive(&mut d, square(80, 0.3)?)?;
        shift_phase(d.tone(), 0.5)?;
        wait(&mut d, 40)?;
        sync(&mut d, &mut r)?;
        readout(&mut r, square(800, 0.05)?)?;
    }

    let detail = compile(&timeline(&target()).unwrap(), &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap()
        .detail()
        .unwrap();
    assert_eq!(detail.clock_ghz, 2.0);
    assert_eq!(detail.lines.len(), 2);
    assert!(detail.acquisitions.is_empty());
    let events = detail.events().collect::<Vec<_>>();
    let [
        DetailEvent::Pulse(drive),
        DetailEvent::ToneChange(change),
        DetailEvent::Wait(wait),
        DetailEvent::Pulse(readout),
    ] = events.as_slice()
    else {
        panic!("unexpected controller events: {events:?}");
    };

    assert_eq!(
        (drive.index, drive.kind, drive.line),
        (0, PulseKind::Drive, Some(0))
    );
    assert_eq!(
        (drive.start_cycles, drive.duration_cycles),
        (Some(0), Some(80))
    );
    assert_eq!(
        (change.index, change.line, change.start_cycles),
        (1, Some(0), Some(80))
    );
    assert_eq!(change.change, "shift_phase");
    assert_eq!(change.phase_rad, Some(0.5));
    assert_eq!(
        change.value.and_then(|value| detail.expression(value)),
        Some(&DetailExpression::Number(0.5))
    );
    assert_eq!((wait.index, wait.line), (2, Some(0)));
    assert_eq!(
        (wait.start_cycles, wait.duration_cycles),
        (Some(80), Some(40))
    );
    assert_eq!(
        (readout.index, readout.kind, readout.line),
        (4, PulseKind::Readout, Some(1))
    );
    assert_eq!(
        (readout.start_cycles, readout.duration_cycles),
        (Some(120), Some(800))
    );
    assert_eq!(
        detail.pulses.as_slice(),
        &[(*drive).clone(), (*readout).clone()]
    );
}

#[test]
fn waits_and_pulses_keep_both_python_branch_arms() {
    #[kernel]
    fn conditional() {
        let q = qudit(0)?;
        let mut d = drive_line(&q)?;
        let mut r = readout_line(&q)?;
        let measured = readout(&mut r, square(32, 0.05)?)?;
        sync(&mut d, &mut r)?;
        if measured {
            wait(&mut d, 8)?;
            drive(&mut d, square(16, 0.2)?)?;
        } else {
            drive(&mut d, square(24, 0.1)?)?;
        }
    }

    let detail: Detail = compile(&conditional(&target()).unwrap(), &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap()
        .detail()
        .unwrap();
    let events = detail.events().collect::<Vec<_>>();
    let [
        DetailEvent::Pulse(readout),
        DetailEvent::Wait(wait),
        DetailEvent::Pulse(positive),
        DetailEvent::Pulse(negative),
    ] = events.as_slice()
    else {
        panic!("unexpected controller events: {events:?}");
    };

    let condition = DetailCondition {
        branch: 0,
        arm: true,
        test: "is_set".into(),
        readouts: vec![0],
        answers: vec![],
        result: None,
        expression: None,
        measurements: None,
    };
    assert!(readout.conditions.is_empty());
    assert_eq!(wait.conditions, std::slice::from_ref(&condition));
    assert_eq!(positive.conditions, std::slice::from_ref(&condition));
    assert_eq!(
        negative.conditions,
        [DetailCondition {
            arm: false,
            ..condition
        }]
    );
    assert_eq!((readout.index, readout.start_cycles), (0, Some(0)));
    assert_eq!((wait.index, wait.start_cycles), (2, Some(32)));
    assert_eq!((positive.index, positive.start_cycles), (3, Some(40)));
    assert_eq!((negative.index, negative.start_cycles), (4, Some(32)));
}
