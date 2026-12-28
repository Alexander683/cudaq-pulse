// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::sync::{
    Arc,
    atomic::{AtomicBool, AtomicUsize, Ordering},
};

use cudaq_pulse::{
    BuildResult, CompileOptions, SimOptions, compile, kernel,
    simulation::{Complex64, CpuProgramOptions, simulate},
    system::{QuantumSystem, SystemError},
};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct Case {
    name: String,
    definition: Value,
    frequencies: [f64; 2],
    levels: [i64; 2],
    lowerings: [Vec<[f64; 2]>; 2],
    operator: Vec<[f64; 2]>,
    initial: Vec<[f64; 2]>,
    density: Vec<[f64; 2]>,
}

#[kernel]
fn idle_pair() -> BuildResult<()> {
    let a = qudit(0)?;
    let b = qudit(1)?;
    let mut first = drive_line(&a)?;
    let mut second = drive_line(&b)?;
    wait(&mut first, 40)?;
    wait(&mut second, 40)
}

#[kernel]
fn idle_first() -> BuildResult<()> {
    let a = qudit(0)?;
    let mut first = drive_line(&a)?;
    wait(&mut first, 40)
}

#[test]
fn static_coupling_cpu_matches_python() -> Result<(), Box<dyn std::error::Error>> {
    let cases: Vec<Case> = serde_json::from_str(include_str!(
        "../../../tests/parity/static_coupling_operator.json"
    ))?;
    for case in cases {
        let plain = QuantumSystem::from_dict(&case.definition)?;
        let calls = Arc::new(AtomicUsize::new(0));
        let enabled = Arc::new(AtomicBool::new(true));
        let [a, b] = case.levels.map(|n| n as usize);
        let dim = a * b;
        let counter = Arc::clone(&calls);
        let operator_enabled = Arc::clone(&enabled);
        let expected_lowerings = case.lowerings;
        let expected_operator = case.operator;
        let rotating = case.name == "rotating";
        let system = plain.with_coupling_operator([1, 0], move |input| {
            counter.fetch_add(1, Ordering::Relaxed);
            assert_eq!(input.levels, [a, b]);
            for (matrix, reference) in input.lowering.iter().zip(&expected_lowerings) {
                compare(matrix, reference, 1e-14);
            }
            let [first, second] = input.lowering;
            let matrix = if rotating {
                let square = product(first, first, dim);
                let adjoint = adjoint(second, dim);
                product(&square, &adjoint, dim)
                    .into_iter()
                    .map(|entry| {
                        Complex64::new(
                            0.4 * entry.real - 0.7 * entry.imaginary,
                            0.7 * entry.real + 0.4 * entry.imaginary,
                        )
                    })
                    .collect()
            } else {
                let n_a = product(&adjoint(first, dim), first, dim);
                let n_b = product(&adjoint(second, dim), second, dim);
                product(&n_a, &n_b, dim)
            };
            compare(&matrix, &expected_operator, 1e-14);
            Ok(if operator_enabled.load(Ordering::Relaxed) {
                matrix
            } else {
                vec![Complex64::default(); dim * dim]
            })
        })?;
        assert_ne!(plain.carrier_frequency(0), Some(case.frequencies[0]));
        for (qudit, frequency) in [0, 1].into_iter().zip(case.frequencies) {
            assert_eq!(system.carrier_frequency(qudit), Some(frequency));
        }
        assert!(matches!(
            system.try_as_dict(),
            Err(SystemError::Definition(_))
        ));
        let target = system.target()?;
        let program = compile(&idle_pair(&target)?, &CompileOptions::default())?.lower(&[])?;
        let initial: Vec<_> = case
            .initial
            .iter()
            .map(|&[re, im]| Complex64::new(re, im))
            .collect();
        let options = SimOptions {
            program: CpuProgramOptions {
                level_counts: &case.levels,
                ..CpuProgramOptions::default()
            },
            initial_state_vector: Some(&initial),
            ..SimOptions::default()
        };
        let observed = simulate(&program, &options)?;
        assert_eq!(calls.load(Ordering::Relaxed), 1);
        compare(observed.density.density(), &case.density, 2e-6);

        let partial = compile(&idle_first(&target)?, &CompileOptions::default())?.lower(&[])?;
        let error = simulate(&partial, &SimOptions::default()).unwrap_err();
        assert!(error.to_string().contains("simulated with both its qudits"));
        assert_eq!(calls.load(Ordering::Relaxed), 1);

        let plain_target = plain.target()?;
        let from_plain =
            compile(&idle_pair(&plain_target)?, &CompileOptions::default())?.lower(&[])?;
        let alternate = simulate(
            &from_plain,
            &SimOptions {
                quantum_system: Some(&system),
                ..options
            },
        )?;
        compare(alternate.density.density(), &case.density, 2e-6);
        assert_eq!(calls.load(Ordering::Relaxed), 2);

        enabled.store(false, Ordering::Relaxed);
        let reloaded = simulate(&program, &options)?;
        assert_eq!(calls.load(Ordering::Relaxed), 3);
        for (row, left) in initial.iter().enumerate() {
            for (column, right) in initial.iter().enumerate() {
                let value = reloaded.density.density()[row * dim + column];
                assert!((value.real - left.real * right.real).abs() < 1e-10);
                assert!(value.imaginary.abs() < 1e-10);
            }
        }
    }
    Ok(())
}

fn compare(actual: &[Complex64], expected: &[[f64; 2]], tolerance: f64) {
    assert_eq!(actual.len(), expected.len());
    for (index, (actual, &[re, im])) in actual.iter().zip(expected).enumerate() {
        assert!(
            (actual.real - re).hypot(actual.imaginary - im) <= tolerance,
            "entry {index}: expected ({re}, {im}), got {actual:?}",
        );
    }
}

fn adjoint(matrix: &[Complex64], dim: usize) -> Vec<Complex64> {
    (0..dim * dim)
        .map(|index| {
            let value = matrix[(index % dim) * dim + index / dim];
            Complex64::new(value.real, -value.imaginary)
        })
        .collect()
}

fn product(left: &[Complex64], right: &[Complex64], dim: usize) -> Vec<Complex64> {
    (0..dim * dim)
        .map(|index| {
            let row = index / dim;
            let col = index % dim;
            let mut result = Complex64::default();
            for mid in 0..dim {
                let a = left[row * dim + mid];
                let b = right[mid * dim + col];
                result.real += a.real * b.real - a.imaginary * b.imaginary;
                result.imaginary += a.real * b.imaginary + a.imaginary * b.real;
            }
            result
        })
        .collect()
}
