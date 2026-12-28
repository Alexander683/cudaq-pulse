// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    CompileOptions, Schedule, ScheduledLineComponent, Target, compile, export::LineRole, kernel,
    system::QuantumSystem,
};
use serde_json::{Value, json};

#[test]
fn shared_line_rows_match_python_allocation_order_and_output_members() {
    #[kernel]
    fn plain() {
        let a = qudit(0)?;
        let d = qudit(1)?;
        let mut drive_d = drive_line(&d)?;
        let mut drive_a = drive_line(&a)?;
        let mut read_d = readout_line(&d)?;
        drive(&mut drive_d, gaussian(40, 0.2, 10.0)?)?;
        drive(&mut drive_a, gaussian(40, 0.2, 10.0)?)?;
        readout(&mut read_d, square(100, 0.2)?)?;
    }

    let qudits = (0..3)
        .map(|index| {
            json!({
                "index": index, "frequency_hz": 5e9 + f64::from(index) * 1e8,
                "anharmonicity_hz": -3e8, "t1_us": 50.0, "t2_star_us": 30.0,
            })
        })
        .collect::<Vec<_>>();
    let target = QuantumSystem::from_dict(&json!({
        "name": "shared-lines", "model": {"kind": "transmon"},
        "clock_ghz": 2.0, "qudits": qudits,
        "control_system": {"controllers": [{
            "drive_lines": [{"qudits": [0, 1], "max_concurrent_tones": 2, "delay_ns": 2.0}, 2],
            "readout_lines": [{"qudits": [0, 1, 2], "max_concurrent_tones": 3}],
        }]},
    }))
    .unwrap()
    .target()
    .unwrap();
    let program = compile(&plain(&target).unwrap(), &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap();
    let lines = program.lines().unwrap();
    let entries = lines
        .iter()
        .map(|line| {
            (
                line.index,
                line.role,
                line.qudits.as_slice(),
                line.controller,
                line.output_qudits.as_deref(),
                line.delay_ns,
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        entries,
        [
            (
                0,
                LineRole::Drive,
                &[1][..],
                Some(0),
                Some(&[0, 1][..]),
                Some(2.0)
            ),
            (
                1,
                LineRole::Drive,
                &[0][..],
                Some(0),
                Some(&[0, 1][..]),
                Some(2.0)
            ),
            (
                2,
                LineRole::Readout,
                &[1][..],
                Some(0),
                Some(&[0, 1, 2][..]),
                Some(0.0)
            ),
        ]
    );
    assert_eq!(
        lines[0].to_string(),
        "Line(index=0, role='drive', qudits=(1,), controller=0, output_qudits=(0, 1), delay_ns=2.0)"
    );
    for event in program.schedule().unwrap().iter() {
        assert_eq!(
            event.qudit(),
            Some(lines[event.line().unwrap() as usize].qudits[0])
        );
    }
}

#[test]
fn coupling_line_rows_keep_python_tuning_and_voltage_fields() {
    #[kernel]
    fn baseband() {
        let first = qudit(0)?;
        let second = qudit(1)?;
        let mut local = coupling_line(&[first])?;
        let mut pair = coupling_line(&[second, first])?;
        drive_coupling(&mut local, square(40, 0.05)?)?;
        drive_coupling(&mut pair, square(40, -0.025)?)?;
    }

    let fixture: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/coupling_line_configuration.json"
    ))
    .unwrap();
    for (name, case) in fixture["cases"].as_object().unwrap() {
        let system = QuantumSystem::from_dict(&case["system"]).unwrap();
        let target = system.target().unwrap();
        let program = compile(
            &baseband(&target).unwrap(),
            &CompileOptions {
                schedule: Schedule::Asap,
                ..CompileOptions::default()
            },
        )
        .unwrap()
        .lower(&[])
        .unwrap();
        let lines = program.lines().unwrap();
        let [local, pair] = lines.as_slice() else {
            panic!("expected two coupling lines")
        };
        assert_eq!(
            (local.index, local.role, local.qudits.as_slice()),
            (0, LineRole::Coupling, &[0][..])
        );
        assert_eq!(
            (pair.index, pair.role, pair.qudits.as_slice()),
            (1, LineRole::Coupling, &[0, 1][..])
        );
        assert_eq!(
            local.component,
            system
                .qudit_flux_tuning(0)
                .cloned()
                .map(ScheduledLineComponent::FluxTuning)
        );
        assert_eq!(
            pair.component,
            system
                .coupling_control(0, 1)
                .cloned()
                .map(ScheduledLineComponent::CouplingControl)
        );
        assert!(local.component.is_some());
        assert!(pair.component.is_some());
        if name == "declared" {
            assert_eq!((local.controller, local.delay_ns), (Some(0), Some(0.0)));
            assert_eq!(local.output_qudits.as_deref(), Some(&[0][..]));
            assert_eq!(local.amplitude_per_volt, Some(-0.25));
            assert_eq!(local.max_volts, Some(2.0));
            assert_eq!((pair.controller, pair.delay_ns), (Some(0), Some(0.0)));
            assert_eq!(pair.output_qudits.as_deref(), Some(&[0, 1][..]));
        } else {
            assert!(lines.iter().all(|line| line.controller.is_none()
                && line.output_qudits.is_none()
                && line.delay_ns.is_none()
                && line.amplitude_per_volt.is_none()
                && line.max_volts.is_none()));
        }
    }
}

#[test]
fn named_line_ordinal_resolves_the_selected_shared_output() {
    #[kernel]
    fn named_readout() {
        let carrier = qudit(0)?;
        let mut line = readout_line_named(&carrier, "feed")?;
        readout(&mut line, square(40, 0.05)?)?;
    }

    let mut document: Value = serde_json::from_str(include_str!(
        "../../../examples/rust/targets/qutrit_second_line.json"
    ))
    .unwrap();
    document["layout"] = json!([0, 1]);
    let control = &mut document["control_system"];
    control["line_owners"] = json!([
        {"controller": 0, "qudit": 0, "role": "readout"},
        {"controller": 0, "qudit": 1, "role": "readout"},
    ]);
    control["controllers"][0]["limits"]["readout_lines"] = json!([
        {"qudit": 0, "name": "local"},
        {"qudits": [0, 1], "name": "feed", "max_concurrent_tones": 2},
    ]);
    let target = Target::from_json(document.to_string()).unwrap();
    let program = compile(&named_readout(&target).unwrap(), &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap();
    let lines = program.lines().unwrap();
    assert_eq!(lines.len(), 1);
    assert_eq!(lines[0].qudits, [0]);
    assert_eq!(lines[0].output_qudits.as_deref(), Some(&[0, 1][..]));
}
