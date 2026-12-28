// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    BuildResult, CompileOptions, NS, compile, kernel,
    simulation::{Complex64, ExpectationWeight, SimOptions, simulate},
    system::QuantumSystem,
};
use serde::Deserialize;

#[derive(Deserialize)]
struct Fixture {
    system: serde_json::Value,
    shots: usize,
    seed: u64,
    dt_ns: f64,
    times_ns: [f64; 2],
    density: Vec<[f64; 2]>,
    values: Vec<f64>,
    counts: Vec<usize>,
    errors: Vec<f64>,
    rare_jump: RareJumpFixture,
}

#[derive(Deserialize)]
struct RareJumpFixture {
    negligible_until_ns: f64,
    allowed_error: f64,
    unresolved_at_ns: f64,
    required_shots: usize,
}

#[test]
fn model_selects_seeded_cpu_trajectories_and_reports_uncertainty() {
    #[kernel]
    fn decay_with_expectations() -> BuildResult<()> {
        let storage = qudit(0)?;
        let mut line = drive_line(&storage)?;
        expectation(&[storage], "centred_population")?;
        wait(&mut line, NS.checked_scale(120.0)?)?;
        expectation(&[storage], "centred_population")?;
        Ok(())
    }

    let fixture: Fixture =
        serde_json::from_str(include_str!("../../../tests/parity/cpu_trajectory.json")).unwrap();
    let target = QuantumSystem::from_dict(&fixture.system)
        .unwrap()
        .target()
        .unwrap();
    let program = compile(
        &decay_with_expectations(&target).unwrap(),
        &CompileOptions::default(),
    )
    .unwrap()
    .lower(&[])
    .unwrap();
    let state = [
        Complex64::default(),
        Complex64::new(1.0, 0.0),
        Complex64::default(),
    ];
    let mut observable = [Complex64::default(); 9];
    observable[0].real = -1.0;
    observable[8].real = 1.0;
    let operators = [(0, observable.as_slice()), (1, observable.as_slice())];
    let options = SimOptions {
        initial_state_vector: Some(&state),
        shots_count: Some(fixture.shots),
        dt_ns: Some(fixture.dt_ns),
        seed: Some(fixture.seed),
        expectations: &operators,
        ..SimOptions::default()
    };
    let missing_count = simulate(
        &program,
        &SimOptions {
            shots_count: None,
            ..options
        },
    )
    .unwrap_err();
    assert!(missing_count.to_string().contains("one per shot"));
    let result = simulate(&program, &options).unwrap();
    assert_eq!(result.trajectory_count(), Some(fixture.shots));
    assert_eq!(result.records.as_ref().unwrap().len(), fixture.shots);
    assert_eq!(result.times_ns, fixture.times_ns);
    assert_eq!(result.density.dimension(), 3);
    assert!(result.postselect(|_| true).is_err());
    for (entry, [real, imaginary]) in result.density.density().iter().zip(fixture.density) {
        assert!((entry.real - real).hypot(entry.imaginary - imaginary) <= 1e-9);
    }
    for number in 0..2 {
        let statistic = result.expectation_statistics(number).unwrap();
        let index = number as usize;
        assert!((statistic.value.real - fixture.values[index]).abs() <= 1e-9);
        assert_eq!(
            statistic.weight,
            ExpectationWeight::Trajectories(fixture.counts[index])
        );
        assert!((statistic.error - fixture.errors[index]).abs() < 2e-5);
    }

    let short = SimOptions {
        program: cudaq_pulse::simulation::CpuProgramOptions {
            window_ns: Some([0.0, 4.0]),
            ..Default::default()
        },
        ..options
    };
    let first = simulate(&program, &short).unwrap();
    assert_eq!(first, simulate(&program, &short).unwrap());
    let other = simulate(
        &program,
        &SimOptions {
            seed: Some(fixture.seed + 1),
            ..short
        },
    )
    .unwrap();
    assert_ne!(first.density, other.density);

    let with_end = |end_ns| SimOptions {
        program: cudaq_pulse::simulation::CpuProgramOptions {
            window_ns: Some([0.0, end_ns]),
            ..options.program
        },
        ..options
    };
    let negligible = simulate(&program, &with_end(fixture.rare_jump.negligible_until_ns))
        .unwrap()
        .expectation_statistics(0)
        .unwrap();
    assert!((negligible.error - fixture.rare_jump.allowed_error).abs() < 2e-5);
    assert!(negligible.error - fixture.errors[0] > 4e-4);
    let error = simulate(&program, &with_end(fixture.rare_jump.unresolved_at_ns))
        .unwrap_err()
        .to_string();
    assert!(error.contains("decay on qudit 0"));
    assert!(error.contains(&format!(
        "use at least {}",
        fixture.rare_jump.required_shots
    )));
}

#[test]
fn cpu_trajectories_apply_cat_register_factors_above_128_levels() {
    #[derive(Deserialize)]
    struct LargeFixture {
        system: serde_json::Value,
        shots: usize,
        seed: u64,
        dt_ns: f64,
        times_ns: [f64; 2],
        dims: [usize; 2],
        initial_basis: usize,
        populations: [Vec<f64>; 2],
    }

    #[kernel]
    fn decay_pair() -> BuildResult<()> {
        let storage = qudit(0)?;
        let buffer = qudit(1)?;
        let mut storage_line = drive_line(&storage)?;
        let mut buffer_line = drive_line(&buffer)?;
        wait(&mut storage_line, NS.checked_scale(40.0)?)?;
        wait(&mut buffer_line, NS.checked_scale(40.0)?)
    }

    let fixture: LargeFixture = serde_json::from_str(include_str!(
        "../../../tests/parity/cpu_trajectory_large.json"
    ))
    .unwrap();
    let target = QuantumSystem::from_dict(&fixture.system)
        .unwrap()
        .target()
        .unwrap();
    let program = compile(&decay_pair(&target).unwrap(), &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap();
    let mut state = vec![Complex64::default(); fixture.dims.iter().product()];
    state[fixture.initial_basis].real = 1.0;
    let result = simulate(
        &program,
        &SimOptions {
            initial_state_vector: Some(&state),
            shots_count: Some(fixture.shots),
            dt_ns: Some(fixture.dt_ns),
            seed: Some(fixture.seed),
            ..SimOptions::default()
        },
    )
    .unwrap();
    assert_eq!(result.trajectory_count(), Some(fixture.shots));
    assert_eq!(result.times_ns, fixture.times_ns);
    assert_eq!(result.dims, fixture.dims);
    assert_eq!(result.density.dimension(), state.len());
    for (qudit, expected) in [0, 1].into_iter().zip(fixture.populations) {
        let actual = result.level_populations(qudit).unwrap();
        assert_eq!(actual.len(), expected.len());
        for (left, right) in actual.into_iter().zip(expected) {
            assert!((left - right).abs() < 1e-9);
        }
    }
}
