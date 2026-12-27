// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{array, f64::consts::FRAC_1_SQRT_2};

use super::{
    Complex64, MAX_PROGRAM_DIMENSION, SimOptions, SimulationBackend,
    ensemble::dimensions,
    qubit_gate::{inner, simulate_gate_state},
};
use crate::{Error, Scheduled};

const COMPUTATIONAL_DIM: usize = 4;
const OPERATOR_SIZE: usize = COMPUTATIONAL_DIM * COMPUTATIONAL_DIM;
type State = [Complex64; COMPUTATIONAL_DIM];
type Operator = [Complex64; OPERATOR_SIZE];

/// Operation metrics on levels 0 and 1 of two physical carriers.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TwoQubitGateMetrics {
    /// One minus the average gate fidelity, including leakage.
    pub error: f64,
    /// Population lost from the computational subspace, averaged over the four basis inputs.
    pub leakage: f64,
    /// The identity probability after undoing the ideal operation.
    pub process_fidelity: f64,
    /// Probabilities of the nonidentity errors in [`Self::PAULI_LABELS`] order.
    pub pauli_errors: [f64; 15],
}

impl TwoQubitGateMetrics {
    /// Labels for `pauli_errors`. The first letter acts on the first carrier in `modes`.
    pub const PAULI_LABELS: [&str; 15] = [
        "IX", "IY", "IZ", "XI", "XX", "XY", "XZ", "YI", "YX", "YY", "YZ", "ZI", "ZX", "ZY", "ZZ",
    ];
}

/// Characterize two carriers' computational subspace against a row-major unitary.
/// The first carrier in `options.program.modes` is the least significant basis digit.
/// Each `reference_turns_rad` entry applies the same output-frame convention as
/// [`super::qubit_gate_metrics`] to that carrier, using a common final frame across
/// all measurement outcomes.
///
/// Evolves 16 computational input states with exact outcome averaging. The supplied
/// initial state and shot count in `options` are replaced for these runs.
pub fn two_qubit_gate_metrics(
    program: &Scheduled,
    options: &SimOptions<'_>,
    ideal: [[Complex64; 4]; 4],
    reference_turns_rad: [f64; 2],
) -> Result<TwoQubitGateMetrics, Error> {
    if options.program.window_ns.is_some() {
        return Err(invalid(
            "two-qubit gate metrics require the entire scheduled program",
        ));
    }
    let dims = dimensions(&options.program)?;
    let [first, second] = dims[..] else {
        return Err(invalid(
            "two-qubit gate metrics require two physical carriers",
        ));
    };
    let dimension = first
        .checked_mul(second)
        .ok_or_else(|| invalid("register dimension exceeds the supported range"))?;
    if first < 2
        || second < 2
        || dimension.checked_mul(dimension).is_none()
        || (matches!(options.backend, SimulationBackend::Cpu) && dimension > MAX_PROGRAM_DIMENSION)
    {
        return Err(invalid(
            "two-qubit gate metrics require a supported register with at least two levels per carrier",
        ));
    }
    if !reference_turns_rad.iter().all(|turn| turn.is_finite()) {
        return Err(invalid("the gate output reference turns must be finite"));
    }

    let columns: [State; COMPUTATIONAL_DIM] = array::from_fn(|i| ideal.map(|row| row[i]));
    let unitary = columns.iter().enumerate().all(|(i, &column)| {
        (inner(column, column).real - 1.0).abs() <= 1e-9
            && columns[..i].iter().all(|&other| {
                let overlap = inner(other, column);
                overlap.real.hypot(overlap.imaginary) <= 1e-9
            })
    });
    if !unitary {
        return Err(invalid("the ideal two-qubit gate must be unitary"));
    }

    let indices = [0, 1, first, first + 1];
    let [first_phase, second_phase] = reference_turns_rad.map(|turn| {
        let (sin, cos) = turn.sin_cos();
        Complex64::new(cos, -sin)
    });
    let frame = [
        Complex64::new(1.0, 0.0),
        first_phase,
        second_phase,
        multiply(first_phase, second_phase),
    ];
    let mut initial = Vec::new();
    initial
        .try_reserve_exact(dimension)
        .map_err(|_| invalid("gate input state exceeds the available storage"))?;
    initial.resize(dimension, Complex64::default());

    let computational = |input| {
        // The columns of the ideal give its inverse action on the input.
        for (index, column) in indices.into_iter().zip(columns) {
            initial[index] = inner(column, input);
        }
        let state = simulate_gate_state(program, options, &initial)?;
        let matrix = state.density();
        Ok(array::from_fn(|i| {
            let row = i / COMPUTATIONAL_DIM;
            let col = i % COMPUTATIONAL_DIM;
            multiply(
                multiply(frame[row], matrix[indices[row] * dimension + indices[col]]),
                conjugate(frame[col]),
            )
        }))
    };
    let map = computational_map(computational)?;
    Ok(metrics(&map))
}

fn invalid(reason: &str) -> Error {
    Error::InvalidSimulationInput(reason.into())
}

fn multiply(a: Complex64, b: Complex64) -> Complex64 {
    Complex64::new(
        a.real * b.real - a.imaginary * b.imaginary,
        a.real * b.imaginary + a.imaginary * b.real,
    )
}

fn conjugate(value: Complex64) -> Complex64 {
    Complex64::new(value.real, -value.imaginary)
}

fn computational_map(
    mut evolve: impl FnMut(State) -> Result<Operator, Error>,
) -> Result<[Operator; OPERATOR_SIZE], Error> {
    let diagonal = |i| i * (COMPUTATIONAL_DIM + 1);
    let mut columns = [[Complex64::default(); OPERATOR_SIZE]; OPERATOR_SIZE];
    for i in 0..COMPUTATIONAL_DIM {
        let mut basis = [Complex64::default(); COMPUTATIONAL_DIM];
        basis[i].real = 1.0;
        columns[diagonal(i)] = evolve(basis)?;
    }
    for i in 0..COMPUTATIONAL_DIM {
        for j in i + 1..COMPUTATIONAL_DIM {
            let mut superposition = [Complex64::default(); COMPUTATIONAL_DIM];
            superposition[i].real = FRAC_1_SQRT_2;
            superposition[j].real = FRAC_1_SQRT_2;
            let real = evolve(superposition)?;
            superposition[j] = Complex64::new(0.0, FRAC_1_SQRT_2);
            let imaginary = evolve(superposition)?;
            // The two superpositions give the image of |i><j| after removing
            // the average of the diagonal images from each.
            for k in 0..OPERATOR_SIZE {
                let a = columns[diagonal(i)][k];
                let b = columns[diagonal(j)][k];
                let avg_real = 0.5 * (a.real + b.real);
                let avg_imaginary = 0.5 * (a.imaginary + b.imaginary);
                let value = Complex64::new(
                    (real[k].real - avg_real) - (imaginary[k].imaginary - avg_imaginary),
                    (real[k].imaginary - avg_imaginary) + (imaginary[k].real - avg_real),
                );
                columns[i * COMPUTATIONAL_DIM + j][k] = value;
                let transpose = (k % COMPUTATIONAL_DIM) * COMPUTATIONAL_DIM + k / COMPUTATIONAL_DIM;
                columns[j * COMPUTATIONAL_DIM + i][transpose] = conjugate(value);
            }
        }
    }
    Ok(columns)
}

/// The basis index and phase obtained by applying one Pauli product to a basis vector.
fn pauli_image(label: usize, mut basis: usize) -> (usize, Complex64) {
    let mut phase = Complex64::new(1.0, 0.0);
    for (qubit, letter) in [label / 4, label % 4].into_iter().enumerate() {
        let bit = 1 << qubit;
        let sign = if basis & bit == 0 { 1.0 } else { -1.0 };
        match letter {
            1 => basis ^= bit,
            2 => {
                basis ^= bit;
                phase = multiply(phase, Complex64::new(0.0, sign));
            }
            3 => phase = multiply(phase, Complex64::new(sign, 0.0)),
            _ => {}
        }
    }
    (basis, phase)
}

fn metrics(columns: &[Operator; OPERATOR_SIZE]) -> TwoQubitGateMetrics {
    let transfer: [f64; OPERATOR_SIZE] = array::from_fn(|label| {
        let images = [0, 1, 2, 3].map(|basis| pauli_image(label, basis));
        let mut trace = 0.0;
        for (out_col, &(out_row, output)) in images.iter().enumerate() {
            for (in_col, &(in_row, input)) in images.iter().enumerate() {
                let element = columns[in_row * COMPUTATIONAL_DIM + in_col]
                    [out_row * COMPUTATIONAL_DIM + out_col];
                trace += multiply(multiply(conjugate(output), element), input).real;
            }
        }
        trace / COMPUTATIONAL_DIM as f64
    });
    let survival = transfer[0];
    let process_fidelity = transfer.iter().sum::<f64>() / OPERATOR_SIZE as f64;
    let anticommutes = |x, y| x != 0 && y != 0 && x != y;
    let pauli_errors = array::from_fn(|index| {
        let a = index + 1;
        transfer
            .iter()
            .enumerate()
            .map(|(b, &value)| {
                let odd = anticommutes(a / 4, b / 4) ^ anticommutes(a % 4, b % 4);
                if odd { -value } else { value }
            })
            .sum::<f64>()
            / OPERATOR_SIZE as f64
    });
    let dim = COMPUTATIONAL_DIM as f64;
    TwoQubitGateMetrics {
        error: 1.0 - (dim * process_fidelity + survival) / (dim + 1.0),
        leakage: 1.0 - survival,
        process_fidelity,
        pauli_errors,
    }
}
