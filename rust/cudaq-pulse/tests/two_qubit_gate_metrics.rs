// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::array;

use cudaq_pulse::{
    BuildResult, CompileOptions, compile, kernel,
    simulation::{
        Complex64, CpuProgramOptions, SimOptions, TwoQubitGateMetrics, two_qubit_gate_metrics,
    },
    system::QuantumSystem,
};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct Fixture {
    system: Value,
    level_counts: [i64; 2],
    dt_ns: f64,
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    phase_rad: f64,
    ideal: String,
    reference_turns_rad: [f64; 2],
    error: f64,
    leakage: f64,
    process_fidelity: f64,
    pauli_errors: std::collections::BTreeMap<String, f64>,
}

#[test]
fn two_qubit_metrics_match_python_for_cz_identity_and_local_phase() {
    #[kernel]
    fn pair(phase: f64) -> BuildResult<()> {
        let q = qudit(0)?;
        let r = qudit(1)?;
        let mut d0 = drive_line(&q)?;
        let mut d1 = drive_line(&r)?;
        drive(&mut d0, square(16, 1e-8)?)?;
        drive(&mut d1, square(16, 1e-8)?)?;
        shift_phase(d0.tone(), phase)
    }

    let fixture: Fixture = serde_json::from_str(include_str!(
        "../../../tests/parity/two_qubit_gate_metrics.json"
    ))
    .unwrap();
    let system = QuantumSystem::from_dict(&fixture.system).unwrap();
    let target = system.target().unwrap();
    let options = SimOptions {
        program: CpuProgramOptions {
            modes: &[0, 1],
            level_counts: &fixture.level_counts,
            qudit_frequency_hz: target.qudit_frequencies_hz(),
            residual_zz: system.residual_zz(),
            ..Default::default()
        },
        dt_ns: Some(fixture.dt_ns),
        ..Default::default()
    };
    for case in fixture.cases {
        let program = compile(
            &pair(&target, case.phase_rad).unwrap(),
            &CompileOptions::default(),
        )
        .unwrap()
        .lower(&[])
        .unwrap();
        let last = match case.ideal.as_str() {
            "identity" => 1.0,
            "cz" => -1.0,
            other => panic!("unknown ideal operation {other}"),
        };
        let diagonal = [1.0, 1.0, 1.0, last];
        let ideal = array::from_fn(|i| {
            array::from_fn(|j| Complex64::new(if i == j { diagonal[i] } else { 0.0 }, 0.0))
        });
        let actual =
            two_qubit_gate_metrics(&program, &options, ideal, case.reference_turns_rad).unwrap();
        let check = |name: &str, got: f64, expected: f64| {
            assert!(
                (got - expected).abs() < 1e-8,
                "{} at phase {}: {name} was {got}, expected {expected}",
                case.ideal,
                case.phase_rad,
            );
        };
        check("gate error", actual.error, case.error);
        check("leakage", actual.leakage, case.leakage);
        check(
            "process fidelity",
            actual.process_fidelity,
            case.process_fidelity,
        );
        for (label, probability) in TwoQubitGateMetrics::PAULI_LABELS
            .into_iter()
            .zip(actual.pauli_errors)
        {
            check(label, probability, case.pauli_errors[label]);
        }
    }
}
