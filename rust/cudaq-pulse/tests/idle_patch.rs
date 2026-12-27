// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    BuildResult, ClassicalArgument, ClassicalFunction, ClassicalType, CompileOptions, DriveLine,
    Line, Measurement, ReadoutLine, Schedule, Target, compile,
    export::{ControllerProgram, EventKind, ExportOptions, Expression},
    kernel,
    system::QuantumSystem,
};
use serde_json::json;

const AUXILIARIES: std::ops::Range<usize> = 9..17;
const LAYERS: [[(usize, usize); 6]; 4] = [
    [(9, 1), (10, 3), (11, 7), (14, 6), (15, 4), (16, 8)],
    [(9, 2), (10, 4), (11, 8), (14, 3), (15, 1), (16, 5)],
    [(10, 0), (11, 4), (12, 6), (13, 3), (14, 7), (15, 5)],
    [(10, 1), (11, 5), (12, 7), (13, 0), (14, 4), (15, 2)],
];
const ROUND: i64 = 1824;
const HOLD: i64 = 2 * ROUND + 1000;

fn target() -> Target {
    let qudits: Vec<_> = (0..18)
        .map(|index| {
            json!({
                "index": index,
                "frequency_hz": 5.0e9 + 1.0e8 * f64::from(index),
                "anharmonicity_hz": -300e6,
                "t1_us": 50.0,
                "t2_star_us": 30.0,
            })
        })
        .collect();
    QuantumSystem::from_dict(&json!({
        "name": "ladder:18",
        "model": {"kind": "transmon"},
        "clock_ghz": 2.0,
        "qudits": qudits,
        "control_system": {"links": {"decoder": {"fixed_ns": 100, "feedback_ns": 50}}},
    }))
    .unwrap()
    .target()
    .unwrap()
}

#[kernel(helper)]
fn patch_lines() -> BuildResult<(Vec<DriveLine>, Vec<ReadoutLine>)> {
    let mut drives = Vec::with_capacity(17);
    let mut readouts = Vec::with_capacity(17);
    for index in 0..17 {
        let qudit = qudit(index)?;
        drives.push(drive_line(&qudit)?);
        readouts.push(readout_line(&qudit)?);
    }
    Ok((drives, readouts))
}

#[kernel(helper)]
fn patch_barrier(drives: &mut [DriveLine], readouts: &mut [ReadoutLine]) -> BuildResult<()> {
    let mut lines: Vec<_> = drives.iter_mut().map(Line::from).collect();
    lines.extend(readouts.iter_mut().map(Line::from));
    sync(&mut lines)
}

#[kernel(helper)]
fn extract(
    drives: &mut [DriveLine],
    readouts: &mut [ReadoutLine],
) -> BuildResult<Vec<Measurement>> {
    let probe = square(400, 0.05)?;
    let flip = square(80, 0.2)?;
    let turn = square(80, 0.1)?;
    for index in AUXILIARIES {
        sync(&mut drives[index], &mut readouts[index])?;
        let excited = readout(&mut readouts[index], probe)?;
        sync(&mut drives[index], &mut readouts[index])?;
        if excited {
            drive(&mut drives[index], flip)?;
        }
    }
    inline(patch_barrier(drives, readouts))?;
    for index in AUXILIARIES {
        drive(&mut drives[index], turn)?;
    }
    for layer in LAYERS {
        inline(patch_barrier(drives, readouts))?;
        for (auxiliary, data) in layer {
            let (before_auxiliary, from_auxiliary) = drives.split_at_mut(auxiliary);
            let data_line = &mut before_auxiliary[data];
            let auxiliary_line = &mut from_auxiliary[0];
            sync(&mut *auxiliary_line, &mut *data_line)?;
            wait(&mut *auxiliary_line, 196)?;
            wait(&mut *data_line, 196)?;
        }
    }
    inline(patch_barrier(drives, readouts))?;
    for index in AUXILIARIES {
        drive(&mut drives[index], turn)?;
    }
    inline(patch_barrier(drives, readouts))?;
    let mut syndrome = Vec::with_capacity(8);
    for line in &mut readouts[AUXILIARIES] {
        syndrome.push(readout(line, probe)?);
    }
    inline(patch_barrier(drives, readouts))?;
    Ok(syndrome)
}

#[kernel(helper)]
fn enqueue_round(
    drives: &mut [DriveLine],
    readouts: &mut [ReadoutLine],
    enqueue: &ClassicalFunction,
) -> BuildResult<()> {
    let syndrome = inline(extract(drives, readouts))?;
    submit_classical(enqueue, &[ClassicalArgument::Measurements(&syndrome)])?;
    Ok(())
}

#[kernel]
fn held_by_neighbour(enqueue: &ClassicalFunction, inserted_rounds: i64) -> BuildResult<()> {
    let (mut drives, mut readouts) = inline(patch_lines())?;
    let other = qudit(17)?;
    let mut neighbour = drive_line(&other)?;
    inline(patch_barrier(&mut drives, &mut readouts))?;
    inline(enqueue_round(&mut drives, &mut readouts, enqueue))?;
    sync(&mut drives[0], &mut neighbour)?;
    for _ in 0..inserted_rounds {
        inline(enqueue_round(&mut drives, &mut readouts, enqueue))?;
    }
    drive(&mut neighbour, square(HOLD, 0.01)?)?;
    {
        let mut lines: Vec<_> = drives.iter_mut().map(Line::from).collect();
        lines.extend(readouts.iter_mut().map(Line::from));
        lines.push(Line::from(&mut neighbour));
        sync(&mut lines)?;
    }
    inline(enqueue_round(&mut drives, &mut readouts, enqueue))
}

#[test]
fn handwritten_patch_rounds_match_python_schedule_and_syndrome_payloads() {
    // Reference: tests/test_idle_anchored_fills.py, held_by_a_neighbour.
    let target = target();
    let mut enqueue = ClassicalFunction::new("enqueue", 0.0);
    enqueue.args = vec![ClassicalType::Bits(8)];
    for schedule in [Schedule::Asap, Schedule::Alap] {
        for (inserted_rounds, round_starts) in
            [(0, vec![0, 6472]), (2, vec![0, ROUND, 2 * ROUND, 6472])]
        {
            let kernel = held_by_neighbour(&target, &enqueue, inserted_rounds).unwrap();
            let options = CompileOptions {
                schedule,
                ..CompileOptions::default()
            };
            let program = compile(&kernel, &options).unwrap().lower(&[]).unwrap();
            assert_eq!(program.duration_cycles().unwrap(), 8496);
            let mut export = ExportOptions::new("ladder:18", &target);
            export.schedule = schedule;
            let controller =
                ControllerProgram::from_bytes(&program.export_v2(&export).unwrap()).unwrap();

            let line_events = |kind| {
                let mut events: Vec<_> = controller
                    .events
                    .iter()
                    .filter(|event| event.kind == kind)
                    .map(|event| {
                        (
                            event.start_cycles.unwrap(),
                            event.duration_cycles.unwrap(),
                            controller.lines[event.line.unwrap()].qudits[0],
                        )
                    })
                    .collect();
                events.sort_unstable();
                events
            };
            let expected_readouts: Vec<_> = round_starts
                .iter()
                .flat_map(|&start| [start, start + 1424])
                .flat_map(|start| (9..17).map(move |qudit| (start, 400, qudit)))
                .collect();
            assert_eq!(line_events(EventKind::Readout), expected_readouts);
            let mut expected_drives: Vec<_> = round_starts
                .iter()
                .flat_map(|&start| [start + 400, start + 480, start + 1344])
                .flat_map(|start| (9..17).map(move |qudit| (start, 80, qudit)))
                .collect();
            expected_drives.push((ROUND, HOLD, 17));
            expected_drives.sort_unstable();
            assert_eq!(line_events(EventKind::Drive), expected_drives);

            let calls: Vec<_> = controller
                .events
                .iter()
                .filter(|event| event.kind == EventKind::Call)
                .collect();
            assert_eq!(calls.len(), round_starts.len());
            assert_eq!(controller.calls.len(), round_starts.len());
            for (round, &start) in round_starts.iter().enumerate() {
                let call = &controller.calls[round];
                let submit = &calls[round];
                let submission = start + ROUND;
                assert_eq!(call.function, "enqueue");
                assert_eq!(call.link_name.as_deref(), Some("decoder"));
                assert_eq!(call.submit_cycles, Some(submission));
                assert_eq!(call.due_cycles, Some(submission + 300));
                assert_eq!(call.taken_cycles, None);
                let payload: Vec<_> = submit
                    .operands
                    .iter()
                    .map(|operand| {
                        let Expression::Readout { readout } = operand else {
                            panic!("an extraction request must send only readouts");
                        };
                        let event = &controller.events[*readout];
                        assert_eq!(event.kind, EventKind::Readout);
                        assert_eq!(event.start_cycles, Some(submission - 400));
                        controller.lines[event.line.unwrap()].qudits[0]
                    })
                    .collect();
                assert_eq!(payload, (9..17).collect::<Vec<_>>());
            }
        }
    }
}
