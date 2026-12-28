// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{
    collections::BTreeMap,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

use cudaq_pulse_sys as sys;

use super::{
    Branch, Complex64, CpuProgramOptions, DensityResult, ExpectationStatistics, ExpectationWeight,
    Operator, ReadoutMode, Sampler, SimOptions, SimulationBackend, SimulationResult, invalid,
};
use crate::{Error, Scheduled};

#[derive(Clone, Debug, PartialEq)]
pub(super) struct Summary {
    pub(super) count: usize,
    pub(super) expectations: BTreeMap<i64, ExpectationStatistics>,
}

struct Trajectory {
    ket: Vec<Complex64>,
    threshold: f64,
    random: u64,
}

pub(super) fn simulate(
    program: &Scheduled,
    options: &SimOptions<'_>,
    dims: Vec<usize>,
    density: Vec<Complex64>,
    operators: Vec<Operator<'_>>,
    times: [f64; 2],
) -> Result<SimulationResult, Error> {
    let module = program.simulation_module();
    if !matches!(options.backend, SimulationBackend::Cpu) {
        return Err(invalid(
            "this register is simulated by trajectories on the CPU backend",
        ));
    }
    if !options.handlers.is_empty()
        || !options.handlers_with_history.is_empty()
        || !program.random_indices().is_empty()
        || module.next_classical_call_with_iq(&[])?.is_some()
    {
        return Err(invalid("CPU trajectories do not take classical calls"));
    }
    if options.readout != ReadoutMode::Ideal
        || !options.readout_assignments.is_empty()
        || options.iq
    {
        return Err(invalid("CPU trajectories require ideal readout without IQ"));
    }
    if module
        .next_measurement(&[])?
        .is_some_and(|stop| stop.measurement.end_ns <= times[1])
    {
        return Err(invalid("CPU trajectories do not take measurements"));
    }
    let count = options.shots_count.ok_or_else(|| {
        invalid("this register is simulated by trajectories, one per shot; pass shots_count")
    })?;
    let dimension = dims.iter().product::<usize>();
    let initial = options.initial_state_vector;
    if initial.is_none()
        && density
            .chunks_exact(dimension)
            .enumerate()
            .any(|(row, entries)| {
                entries
                    .iter()
                    .enumerate()
                    .any(|(column, value)| row != column && *value != Complex64::default())
            })
    {
        return Err(invalid(
            "CPU trajectories require an initial ket or a diagonal density",
        ));
    }
    let populations = density
        .iter()
        .step_by(dimension + 1)
        .map(|entry| entry.real.max(0.0))
        .collect::<Vec<_>>();
    let unresolved = unresolved_jumps(program, options, initial, &populations, times, count)?;
    let seed = options.seed.unwrap_or_else(|| {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |time| time.as_nanos() as u64)
    });
    let mut root = Sampler(seed);
    let mut trajectories = Vec::new();
    trajectories
        .try_reserve_exact(count)
        .map_err(|_| invalid("the trajectory count exceeds the available storage"))?;
    for _ in 0..count {
        let threshold = root.unit().max(f64::EPSILON / 4.0);
        let ket = initial.map_or_else(
            || {
                let mut ket = vec![Complex64::default(); dimension];
                ket[root.draw(&populations)].real = 1.0;
                ket
            },
            <[Complex64]>::to_vec,
        );
        trajectories.push(Trajectory {
            ket,
            threshold,
            random: root.word(),
        });
    }

    let mut time = times[0];
    let mut expectations = BTreeMap::new();
    for operator in operators {
        let (diagonal, low, high) = expectation_diagonal(&dims, &operator)?;
        let stop = time.max(operator.time);
        evolve(program, options, &mut trajectories, [time, stop])?;
        time = stop;
        let samples = trajectories
            .iter()
            .map(|trajectory| {
                let norm = norm(&trajectory.ket);
                trajectory
                    .ket
                    .iter()
                    .zip(&diagonal)
                    .map(|(&amplitude, &value)| squared(amplitude) * value)
                    .sum::<f64>()
                    / norm
            })
            .collect::<Vec<_>>();
        expectations.insert(operator.number, estimate(&samples, low, high, unresolved));
    }
    evolve(program, options, &mut trajectories, [time, times[1]])?;

    let mut density = DensityResult {
        dimension,
        density: vec![Complex64::default(); dimension * dimension],
    };
    for trajectory in &trajectories {
        let scale = (norm(&trajectory.ket) * count as f64).recip();
        for (row, left) in trajectory.ket.iter().enumerate() {
            for (column, right) in trajectory.ket.iter().enumerate() {
                let entry = &mut density.density[row * dimension + column];
                entry.real += scale * (left.real * right.real + left.imaginary * right.imaginary);
                entry.imaginary +=
                    scale * (left.imaginary * right.real - left.real * right.imaginary);
            }
        }
    }
    let branch = Branch {
        levels: Vec::new(),
        probability: 1.0,
        calls: Vec::new(),
        values: expectations
            .iter()
            .map(|(&key, result)| (key, result.value))
            .collect(),
        true_levels: Vec::new(),
        state: Arc::new(density.clone()),
    };
    Ok(SimulationResult {
        density,
        dims,
        qudits: options.program.modes.to_vec(),
        measurements: Vec::new(),
        branches: vec![branch],
        records: Some(vec![Vec::new(); count]),
        times_ns: times,
        acceptance: 1.0,
        expectation_shots: None,
        trajectory: Some(Summary {
            count,
            expectations,
        }),
        true_records: None,
        callback_iq: None,
        iq: None,
        coarse_step_warning: None,
    })
}

fn evolve(
    program: &Scheduled,
    options: &SimOptions<'_>,
    trajectories: &mut [Trajectory],
    window: [f64; 2],
) -> Result<(), Error> {
    if window[0] == window[1] {
        return Ok(());
    }
    let settings = interval_options(options, window)?;
    let module = program.simulation_module();
    for trajectory in trajectories {
        module.evolve_cpu_trajectory(
            &settings,
            &mut trajectory.ket,
            &mut trajectory.threshold,
            &mut trajectory.random,
        )?;
    }
    Ok(())
}

fn interval_options<'a>(
    options: &SimOptions<'a>,
    window: [f64; 2],
) -> Result<CpuProgramOptions<'a>, Error> {
    let steps = if let Some(step) = options.dt_ns {
        let count = ((window[1] - window[0]) / step - 1e-9).ceil();
        if count >= i64::MAX as f64 {
            return Err(invalid(
                "trajectory integration step count exceeds the supported range",
            ));
        }
        count.max(1.0) as usize
    } else {
        options.program.steps
    };
    Ok(CpuProgramOptions {
        window_ns: Some(window),
        steps,
        initial_density: &[],
        ..options.program
    })
}

// The Poisson mean for which fewer than 30 first jumps occur with a
// probability of 1 - erf(4 / sqrt(2)).
const RESOLVED_JUMPS: f64 = 55.67894548710412;

fn negligible(count: usize) -> f64 {
    1.0 / (60.0 * (count as f64).sqrt())
}

fn unresolved_jumps(
    program: &Scheduled,
    options: &SimOptions<'_>,
    initial: Option<&[Complex64]>,
    populations: &[f64],
    times: [f64; 2],
    count: usize,
) -> Result<f64, Error> {
    if times[0] == times[1] {
        return Ok(0.0);
    }
    let module = program.simulation_module();
    let settings = interval_options(options, times)?;
    let mut probabilities: Option<Vec<sys::cqp_cpu_first_jump>> = None;
    let mut add_channels = |ket: &[Complex64], weight: f64| -> Result<(), Error> {
        let mut channels = module.cpu_trajectory_first_jumps(&settings, ket)?;
        for channel in &mut channels {
            if !(channel.probability >= 0.0 && channel.probability.is_finite()) {
                return Err(invalid("CPU trajectory first-jump probabilities diverged"));
            }
            channel.probability *= weight;
        }
        if let Some(total) = &mut probabilities {
            for (total, channel) in total.iter_mut().zip(channels) {
                total.probability += channel.probability;
            }
        } else {
            probabilities = Some(channels);
        }
        Ok(())
    };
    let mut left_out = 0.0;
    if let Some(ket) = initial {
        add_channels(ket, 1.0)?;
    } else {
        let total = populations.iter().sum::<f64>();
        let mut ket = vec![Complex64::default(); populations.len()];
        for (basis, population) in populations.iter().enumerate() {
            let weight = population / total;
            if weight <= negligible(count) {
                left_out += weight;
            } else {
                ket[basis].real = 1.0;
                add_channels(&ket, weight)?;
                ket[basis].real = 0.0;
            }
        }
    }
    check_jump_resolution(options, &probabilities.unwrap_or_default(), count)
        .map(|unresolved| unresolved + left_out)
}

fn check_jump_resolution(
    options: &SimOptions<'_>,
    channels: &[sys::cqp_cpu_first_jump],
    count: usize,
) -> Result<f64, Error> {
    let mut needed = count;
    let mut first = None;
    let mut limiting = None;
    loop {
        let open = channels
            .iter()
            .enumerate()
            .filter(|(_, channel)| {
                let p = channel.probability;
                p > negligible(needed) && p * (needed as f64) < RESOLVED_JUMPS
            })
            .min_by(|(_, a), (_, b)| a.probability.total_cmp(&b.probability));
        let Some((index, channel)) = open else { break };
        first.get_or_insert(index);
        limiting = Some(index);
        needed = ((RESOLVED_JUMPS / channel.probability).ceil() as usize).max(
            needed.checked_add(1).ok_or_else(|| {
                invalid("no supported trajectory count resolves every first-jump channel")
            })?,
        );
    }
    if let (Some(first), Some(limiting)) = (first, limiting) {
        let channel = channels[first];
        let first_name = jump_name(options, channel, first);
        let mut error = format!(
            "{count} trajectories cannot resolve a branch of probability {:.2e} ({first_name}); use at least {needed}",
            channel.probability
        );
        if limiting != first {
            let channel = channels[limiting];
            let name = jump_name(options, channel, limiting);
            error.push_str(&format!(
                ", which a branch of probability {:.2e} ({name}) sets",
                channel.probability
            ));
        }
        return Err(invalid(error));
    }
    Ok(channels
        .iter()
        .map(|channel| channel.probability)
        .filter(|&p| p * (count as f64) < RESOLVED_JUMPS)
        .sum())
}

fn jump_name(options: &SimOptions<'_>, channel: sys::cqp_cpu_first_jump, index: usize) -> String {
    let Some(&carrier) = usize::try_from(channel.mode)
        .ok()
        .and_then(|mode| options.program.modes.get(mode))
    else {
        return format!("jump channel {index}");
    };
    let kind = match channel.kind {
        sys::CQP_CPU_JUMP_DECAY => "decay",
        sys::CQP_CPU_JUMP_EXCITATION => "thermal excitation",
        sys::CQP_CPU_JUMP_DEPHASING => "dephasing",
        _ => "a jump",
    };
    if let Some(qudit) = options
        .quantum_system
        .and_then(|system| system.qudits().get(&carrier))
        && !qudit.label.is_empty()
    {
        format!("{kind} on qudit {carrier} ({:?})", qudit.label)
    } else {
        format!("{kind} on qudit {carrier}")
    }
}

fn squared(value: Complex64) -> f64 {
    value.real * value.real + value.imaginary * value.imaginary
}

fn norm(ket: &[Complex64]) -> f64 {
    ket.iter().copied().map(squared).sum()
}

fn expectation_diagonal(
    dims: &[usize],
    operator: &Operator<'_>,
) -> Result<(Vec<f64>, f64, f64), Error> {
    let width = operator
        .modes
        .iter()
        .map(|&mode| dims[mode])
        .product::<usize>();
    for (index, value) in operator.matrix.iter().enumerate() {
        if value.imaginary != 0.0 || (index % (width + 1) != 0 && value.real != 0.0) {
            return Err(invalid(
                "CPU trajectory expectations require real diagonal operators",
            ));
        }
    }
    let diagonal = operator
        .matrix
        .iter()
        .step_by(width + 1)
        .map(|value| value.real);
    let low = diagonal.clone().fold(f64::INFINITY, f64::min);
    let high = diagonal.fold(f64::NEG_INFINITY, f64::max);
    let strides: Vec<_> = dims
        .iter()
        .scan(1, |stride, &levels| {
            let prior = *stride;
            *stride *= levels;
            Some(prior)
        })
        .collect();
    let values = (0..dims.iter().product::<usize>())
        .map(|basis| {
            let index = operator.modes.iter().fold(0, |index, &mode| {
                index * dims[mode] + basis / strides[mode] % dims[mode]
            });
            operator.matrix[index * (width + 1)].real
        })
        .collect();
    Ok((values, low, high))
}

// ln(2 / alpha) for the two-sided confidence of four normal standard errors.
const LOG_CAPITAL: f64 = 10.360101486527292;

fn estimate(samples: &[f64], low: f64, high: f64, unresolved: f64) -> ExpectationStatistics {
    let count = samples.len() as f64;
    let average = samples.iter().sum::<f64>() / count;
    let span = high - low;
    let unit: Vec<_> = samples
        .iter()
        .map(|value| {
            if span > 0.0 {
                ((value - low) / span).clamp(0.0, 1.0)
            } else {
                0.0
            }
        })
        .collect();
    let complement: Vec<_> = unit.iter().map(|value| 1.0 - value).collect();
    let error = if samples.len() == 1 {
        f64::NAN
    } else if span == 0.0 {
        0.0
    } else {
        let mut sum = 0.5;
        let mut spread = 0.25;
        let bets = unit
            .iter()
            .enumerate()
            .map(|(index, &value)| {
                let before = (index + 1) as f64;
                let bet = ((2.0 * LOG_CAPITAL / count) / (spread / before)).sqrt();
                sum += value;
                spread += (value - sum / (before + 1.0)).powi(2);
                bet
            })
            .collect::<Vec<_>>();
        let centre = unit.iter().sum::<f64>() / count;
        let lower = lowest_mean(&unit, &bets);
        let upper = 1.0 - lowest_mean(&complement, &bets);
        span * ((centre - lower).max(upper - centre).max(0.0) + unresolved)
    };
    ExpectationStatistics {
        value: Complex64::new(average, 0.0),
        error,
        weight: ExpectationWeight::Trajectories(samples.len()),
    }
}

fn lowest_mean(values: &[f64], bets: &[f64]) -> f64 {
    let excess = |candidate: f64| {
        let cap = 0.75 / candidate;
        values
            .iter()
            .zip(bets)
            .map(|(&value, &bet)| ((value - candidate) * bet.min(cap)).ln_1p())
            .sum::<f64>()
            - LOG_CAPITAL
    };
    if excess(0.0) < 0.0 {
        return 0.0;
    }
    let (mut lower, mut upper) = (0.0, 1.0);
    for _ in 0..52 {
        let point = (lower + upper) * 0.5;
        if excess(point) >= 0.0 {
            lower = point;
        } else {
            upper = point;
        }
    }
    lower
}
