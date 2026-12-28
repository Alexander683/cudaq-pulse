// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    CompileOptions, DetailEvent, Target, compile,
    export::{ExportOptions, Waveform},
    kernel,
};
use serde_json::Value;

#[test]
fn selected_detail_uses_exported_controller_cycles_and_global_line_indices() {
    #[kernel]
    fn two_controllers() {
        let a = qudit(0)?;
        let b = qudit(1)?;
        let mut first = drive_line(&a)?;
        let mut second = drive_line(&b)?;
        drive(&mut first, gaussian(32, 0.1, 8.0)?)?;
        drive(&mut second, gaussian(32, 0.1, 8.0)?)?;
        wait(&mut second, 16)?;
    }

    let corpus: Value =
        serde_json::from_str(include_str!("../../../tests/parity/controller_v1_abi.json")).unwrap();
    let target = Target::from_json(
        corpus["validation_programs"]["validation--mixed-clocks"]["target"].to_string(),
    )
    .unwrap();
    let program = compile(
        &two_controllers(&target).unwrap(),
        &CompileOptions::default(),
    )
    .unwrap()
    .lower(&[])
    .unwrap();
    let options = ExportOptions::new("validation", &target);
    let whole = program.detail().unwrap();
    assert_eq!(whole.pulses.len(), 2);

    for controller in [0, 1] {
        let detail = program.detail_for_controller(controller).unwrap();
        let exported: Value =
            serde_json::from_slice(&program.export_v1(&options, Some(controller)).unwrap())
                .unwrap();
        assert_eq!(detail.clock_ghz, exported["clock_ghz"].as_f64().unwrap());
        let lines = detail
            .controller_lines()
            .map(|(index, line, frequency)| (index, line.qudit, frequency))
            .collect::<Vec<_>>();
        assert_eq!(
            lines,
            [(
                controller,
                Some(controller as i64),
                Some(target.qudit_frequencies_hz()[controller])
            )]
        );
        let records = detail.events().collect::<Vec<_>>();
        let rows = exported["events"].as_array().unwrap();
        assert_eq!(records.len(), rows.len());
        for (record, row) in records.into_iter().zip(rows) {
            let (index, line, start, duration) = match record {
                DetailEvent::Pulse(pulse) => {
                    let waveform: Waveform =
                        serde_json::from_value(row["waveform"].clone()).unwrap();
                    assert_eq!(pulse.waveform(&detail), Some(&waveform));
                    (
                        pulse.index,
                        pulse.line,
                        pulse.start_cycles,
                        pulse.duration_cycles,
                    )
                }
                DetailEvent::Wait(wait) => (
                    wait.index,
                    wait.line,
                    wait.start_cycles,
                    wait.duration_cycles,
                ),
                other => panic!("unexpected detail record: {other:?}"),
            };
            assert_eq!(row["index"], index);
            assert_eq!(row["line"].as_u64(), line.map(|line| line as u64));
            assert_eq!(row["start_cycles"].as_i64(), start);
            assert_eq!(row["duration_cycles"].as_i64(), duration);
        }
    }
    assert!(program.detail_for_controller(2).is_err());
}
