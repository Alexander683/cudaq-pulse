// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

#![cfg(feature = "macros")]

use cudaq_pulse::{
    Argument, BuildError, BuildResult, CompileOptions, NS, Param, Target, compile,
    export::{Expression, Scalar, Waveform},
    kernel,
    system::QuantumSystem,
};
use serde::Deserialize;

#[derive(Deserialize)]
struct Fixture {
    areas: Vec<f64>,
    length_areas: Vec<f64>,
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    system: serde_json::Value,
    amplitudes: Vec<f64>,
    solved: Vec<SolvedPulse>,
}

#[derive(Deserialize)]
struct SolvedPulse {
    duration: i64,
    amplitude: f64,
    sigma: f64,
}

#[kernel]
fn rabi() -> BuildResult<()> {
    let qudit = qudit(0)?;
    let mut line = drive_line(&qudit)?;
    let area = Param::<f64>::new(0, "area");
    drive_gaussian_area(&mut line, NS.checked_scale(40.0)?, &area)
}

#[kernel]
fn rabi_length() {
    let qudit = qudit(0)?;
    let mut line = drive_line(&qudit)?;
    let area = Param::<f64>::new(0, "area");
    drive_gaussian_area_with_ceiling(&mut line, 0.05, &area)?;
}

#[kernel]
fn rabi_known_area(area: f64, ceiling: f64) {
    let qudit = qudit(0)?;
    let mut line = drive_line(&qudit)?;
    drive_gaussian_area_with_ceiling(&mut line, ceiling, area)?;
}

fn scalar(waveform: &Waveform, parameter: &str) -> f64 {
    match waveform.params.as_ref().unwrap()[parameter].as_ref() {
        Some(Expression::Scalar(Scalar::Float(value))) => *value,
        Some(Expression::Scalar(Scalar::Int(value))) => *value as f64,
        _ => panic!("{parameter} should be numeric after lowering"),
    }
}

#[test]
fn fixed_gaussian_area_sweep_matches_python() -> Result<(), Box<dyn std::error::Error>> {
    let fixture: Fixture =
        serde_json::from_str(include_str!("../../../tests/parity/waveform_area.json"))?;
    for case in fixture.cases {
        let system = QuantumSystem::from_dict(&case.system)?;
        let target = system.target()?;
        let compiled = compile(&rabi(&target)?, &CompileOptions::default())?;
        let [parameter] = compiled.parameters() else {
            panic!("only the area is a numeric parameter");
        };
        assert_eq!(parameter.name.as_ref(), "area");
        assert_eq!(case.amplitudes.len(), fixture.areas.len());
        for (&area, expected) in fixture.areas.iter().zip(case.amplitudes) {
            let program = compiled.lower(&[Argument::Float(area)])?;
            let detail = program.detail()?;
            let [pulse] = detail.pulses.as_slice() else {
                panic!("one drive for each area");
            };
            assert_eq!(pulse.qudit, Some(0));
            assert_eq!(pulse.frequency_hz, Some(target.qudit_frequencies_hz()[0]));
            assert_eq!(pulse.start_cycles, Some(0));
            assert_eq!(pulse.duration_cycles, Some(80));
            let waveform = detail.waveform(pulse.waveform.unwrap()).unwrap();
            assert_eq!(waveform.shape, "gaussian");
            assert_eq!(scalar(waveform, "duration"), 80.0);
            assert_eq!(scalar(waveform, "sigma"), 20.0);
            let amplitude = scalar(waveform, "amplitude");
            assert!(
                (amplitude - expected).abs() <= 1e-12 * expected.abs().max(1.0),
                "{} at {area} radians: {amplitude} differs from {expected}",
                system.name()
            );
        }
    }
    Ok(())
}

#[test]
fn solved_gaussian_length_sweep_matches_python() -> Result<(), Box<dyn std::error::Error>> {
    let fixture: Fixture =
        serde_json::from_str(include_str!("../../../tests/parity/waveform_area.json"))?;
    for case in fixture.cases {
        let system = QuantumSystem::from_dict(&case.system)?;
        let target = system.target()?;
        let options = CompileOptions::default();
        let compiled = compile(&rabi_length(&target)?, &options)?;
        assert_eq!(compiled.parameters()[0].name.as_ref(), "area");
        assert_eq!(fixture.length_areas.len(), case.solved.len());
        for (&area, expected) in fixture.length_areas.iter().zip(case.solved) {
            let runtime = compiled.lower(&[Argument::Float(area)])?;
            let fixed = compile(&rabi_known_area(&target, area, 0.05)?, &options)?.lower(&[])?;
            for program in [runtime, fixed] {
                let detail = program.detail()?;
                let [pulse] = detail.pulses.as_slice() else {
                    panic!("one drive for each area");
                };
                assert_eq!(pulse.duration_cycles, Some(expected.duration));
                let waveform = detail.waveform(pulse.waveform.unwrap()).unwrap();
                assert_eq!(scalar(waveform, "sigma"), expected.sigma);
                let amplitude = scalar(waveform, "amplitude");
                assert!(amplitude.abs() <= 0.05);
                assert!(
                    (amplitude - expected.amplitude).abs() <= 1e-13,
                    "{} at {area} radians: {amplitude} differs from {}",
                    system.name(),
                    expected.amplitude
                );
            }
        }
        assert!(matches!(
            rabi_known_area(&target, 1.0, 0.0),
            Err(BuildError::InvalidWaveform(_))
        ));
        assert!(matches!(
            rabi_known_area(&target, 1e10, 0.05),
            Err(BuildError::InvalidDuration(_))
        ));
    }
    Ok(())
}

#[test]
fn gaussian_area_needs_physical_rate_and_fixed_length() -> Result<(), Box<dyn std::error::Error>> {
    #[kernel]
    fn length_parameter() -> BuildResult<()> {
        let qudit = qudit(0)?;
        let mut line = drive_line(&qudit)?;
        let length = Param::<i64>::new(0, "length");
        drive_gaussian_area(&mut line, length.expr(), 1.0)
    }

    #[kernel]
    fn carrier_parameter() -> BuildResult<()> {
        let qudit = runtime_qudit(0)?;
        let mut line = drive_line(&qudit)?;
        drive_gaussian_area(&mut line, 80, 1.0)
    }

    let target = QuantumSystem::from_spec("transmon_surface17")?.target()?;
    let restored = Target::from_json(target.canonical_json())?;
    assert_eq!(target.canonical_json(), restored.canonical_json());
    assert!(matches!(rabi(&restored), Err(BuildError::Calibration(_))));
    assert!(matches!(
        length_parameter(&target),
        Err(BuildError::InvalidDuration(_))
    ));
    assert!(matches!(
        carrier_parameter(&target),
        Err(BuildError::Calibration(_))
    ));
    Ok(())
}
