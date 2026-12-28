// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::array;

use cudaq_pulse::{
    Argument, BuildResult, CompileOptions, Gate, Param, compile, kernel,
    simulation::{
        Complex64, CpuProgramOptions, GateUnitary, SimOptions, TwoQubitGateMetrics,
        gate_reference_turns, simulate_for_gate_metrics, simulate_sweep_for_gate_metrics,
        two_qubit_gate_metrics,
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
    branched: BranchedFrames,
    single_qubit: SingleQubit,
    swept_qubit: SweptQubit,
}

#[derive(Deserialize)]
struct BranchedFrames {
    equal_turns_rad: [f64; 1],
    unequal_error: String,
}

#[derive(Deserialize)]
struct SingleQubit {
    error: f64,
    leakage: f64,
    pauli_errors: std::collections::BTreeMap<String, f64>,
    x90_error: f64,
    x90_pauli_errors: std::collections::BTreeMap<String, f64>,
}

#[derive(Deserialize)]
struct SweptQubit {
    shape: Vec<usize>,
    errors: Vec<f64>,
    leakage: Vec<f64>,
    pauli_errors: std::collections::BTreeMap<String, Vec<f64>>,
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
        let check = |name: &str, got: f64, expected: f64| {
            assert!(
                (got - expected).abs() < 1e-8,
                "{} at phase {}: {name} was {got}, expected {expected}",
                case.ideal,
                case.phase_rad,
            );
        };
        let turns: [f64; 2] = gate_reference_turns(&program, &options.program)
            .unwrap()
            .try_into()
            .unwrap();
        for (got, expected) in turns.into_iter().zip(case.reference_turns_rad) {
            check("final drive reference", got, expected);
        }
        let actual = two_qubit_gate_metrics(&program, &options, ideal, turns).unwrap();
        let result = simulate_for_gate_metrics(&program, &options).unwrap();
        let gate = if case.ideal == "cz" {
            GateUnitary::Named(Gate::Cz)
        } else {
            GateUnitary::from(ideal)
        };
        check(
            "result gate error",
            result.gate_error(gate).unwrap(),
            case.error,
        );
        check("result leakage", result.leakage().unwrap(), case.leakage);
        let result_pauli = result.pauli_error(gate).unwrap();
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
            check(label, result_pauli[label], case.pauli_errors[label]);
        }
    }
}

#[test]
fn single_qubit_result_metrics_match_python_and_refuse_postselection() {
    #[kernel]
    fn single() -> BuildResult<()> {
        let q = qudit(0)?;
        let mut output = drive_line(&q)?;
        drive(&mut output, square(16, 1e-8)?)?;
        shift_phase(output.tone(), 0.7)
    }

    let fixture: Fixture = serde_json::from_str(include_str!(
        "../../../tests/parity/two_qubit_gate_metrics.json"
    ))
    .unwrap();
    let system = QuantumSystem::from_dict(&fixture.system).unwrap();
    let target = system.target().unwrap();
    let program = compile(&single(&target).unwrap(), &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap();
    let options = SimOptions {
        program: CpuProgramOptions {
            modes: &[0],
            level_counts: &[3],
            ..Default::default()
        },
        dt_ns: Some(fixture.dt_ns),
        ..Default::default()
    };
    let result = simulate_for_gate_metrics(&program, &options).unwrap();
    let expected = fixture.single_qubit;
    let near = |actual: f64, reference: f64| {
        assert!((actual - reference).abs() < 1e-8, "{actual} vs {reference}");
    };
    near(result.gate_error(Gate::Z).unwrap(), expected.error);
    near(result.leakage().unwrap(), expected.leakage);
    for (label, value) in result.pauli_error(Gate::Z).unwrap() {
        near(value, expected.pauli_errors[label]);
    }
    near(result.gate_error(Gate::X90).unwrap(), expected.x90_error);
    for (label, value) in result.pauli_error(Gate::X90).unwrap() {
        near(value, expected.x90_pauli_errors[label]);
    }
    let retained = result.postselect(|_| true).unwrap();
    assert_eq!(retained.acceptance, 1.0);
    assert_eq!(
        retained.leakage().unwrap_err().kind(),
        cudaq_pulse::ErrorKind::Unsupported
    );
    near(result.leakage().unwrap(), expected.leakage);
}

#[test]
fn gate_metric_sweep_shape_and_values_match_python() {
    #[kernel]
    fn swept() -> BuildResult<()> {
        let q = qudit(0)?;
        let mut output = drive_line(&q)?;
        let phase = Param::<f64>::new(0, "phase");
        drive(&mut output, square(16, 1e-8)?)?;
        shift_phase(output.tone(), &phase)
    }

    let fixture: Fixture = serde_json::from_str(include_str!(
        "../../../tests/parity/two_qubit_gate_metrics.json"
    ))
    .unwrap();
    let system = QuantumSystem::from_dict(&fixture.system).unwrap();
    let target = system.target().unwrap();
    let options = SimOptions {
        program: CpuProgramOptions {
            modes: &[0],
            level_counts: &[3],
            ..Default::default()
        },
        dt_ns: Some(fixture.dt_ns),
        ..Default::default()
    };
    let sweep = {
        let program = compile(&swept(&target).unwrap(), &CompileOptions::default()).unwrap();
        simulate_sweep_for_gate_metrics(
            &program,
            &[2, 2],
            [0.0, 0.2, 0.5, 0.7].map(|phase| [Argument::Float(phase)]),
            &options,
        )
        .unwrap()
    };
    let expected = fixture.swept_qubit;
    assert_eq!(sweep.shape(), expected.shape);
    assert_eq!(sweep.ndim(), 2);
    assert_eq!(sweep.size(), 4);
    assert!(sweep.get(&[0, 2]).is_none());
    let gate = Gate::X90;
    let near = |actual: &[f64], reference: &[f64]| {
        assert_eq!(actual.len(), reference.len());
        for (&a, &b) in actual.iter().zip(reference) {
            assert!((a - b).abs() < 1e-8, "{a} vs {b}");
        }
    };
    near(&sweep.gate_error(gate).unwrap(), &expected.errors);
    near(&sweep.leakage().unwrap(), &expected.leakage);
    for (label, values) in sweep.pauli_error(gate).unwrap() {
        near(&values, &expected.pauli_errors[label]);
    }
    let member = sweep.get(&[1, 0]).unwrap();
    near(&[member.gate_error(gate).unwrap()], &expected.errors[2..3]);
}

#[test]
fn gate_reference_turns_match_python_on_measurement_paths() {
    #[kernel]
    fn tone(alternative: f64) -> BuildResult<()> {
        let q = qudit(0)?;
        let mut output = drive_line(&q)?;
        let mut input = readout_line(&q)?;
        drive(&mut output, square(16, 0.05)?)?;
        sync(&mut output, &mut input)?;
        let measured = readout(&mut input, square(16, 0.05)?)?;
        sync(&mut output, &mut input)?;
        if measured {
            shift_phase(output.tone(), alternative)?;
        } else {
            shift_phase(output.tone(), 0.5)?;
        }
        Ok(())
    }

    let fixture: Fixture = serde_json::from_str(include_str!(
        "../../../tests/parity/two_qubit_gate_metrics.json"
    ))
    .unwrap();
    let system = QuantumSystem::from_dict(&fixture.system).unwrap();
    let target = system.target().unwrap();
    let program = |phase| {
        compile(&tone(&target, phase).unwrap(), &CompileOptions::default())
            .unwrap()
            .lower(&[])
            .unwrap()
    };
    let options = CpuProgramOptions {
        modes: &[0],
        ..Default::default()
    };
    let turns = gate_reference_turns(&program(0.5), &options).unwrap();
    assert_eq!(turns.len(), 1);
    assert!((turns[0] - fixture.branched.equal_turns_rad[0]).abs() < 1e-12);
    let error = gate_reference_turns(&program(0.75), &options).unwrap_err();
    assert_eq!(error.kind(), cudaq_pulse::ErrorKind::Unsupported);
    assert_eq!(error.to_string(), fixture.branched.unequal_error);
}
