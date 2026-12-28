// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use super::{Complex64, Error, Sampler, invalid, spectrum::diagonalize};

pub(super) enum Initial<'a> {
    Ket(&'a [Complex64]),
    Mixture(Mixture),
}

pub(super) struct Mixture {
    pub(super) weights: Vec<f64>,
    vectors: Vec<Complex64>,
}

impl<'a> Initial<'a> {
    pub(super) fn prepare(
        ket: Option<&'a [Complex64]>,
        density: Vec<Complex64>,
        dimension: usize,
    ) -> Result<Self, Error> {
        if let Some(ket) = ket {
            return Ok(Self::Ket(ket));
        }
        let diagonal = density
            .iter()
            .enumerate()
            .all(|(index, entry)| index % (dimension + 1) == 0 || *entry == Complex64::default());
        let (mut weights, vectors) = if diagonal {
            (
                density
                    .iter()
                    .step_by(dimension + 1)
                    .map(|entry| entry.real)
                    .collect(),
                Vec::new(),
            )
        } else {
            diagonalize(density, dimension, true)?
        };
        for weight in &mut weights {
            *weight = weight.max(0.0);
        }
        let total = weights.iter().sum::<f64>();
        if !(total > 0.0 && total.is_finite()) {
            return Err(invalid(
                "initial trajectory density needs a positive finite trace",
            ));
        }
        for weight in &mut weights {
            *weight /= total;
        }
        Ok(Self::Mixture(Mixture { weights, vectors }))
    }

    pub(super) fn draw(&self, random: &mut Sampler) -> Vec<Complex64> {
        match self {
            Self::Ket(ket) => ket.to_vec(),
            Self::Mixture(mixture) => {
                let mut ket = vec![Complex64::default(); mixture.weights.len()];
                mixture.state(random.draw(&mixture.weights), &mut ket);
                ket
            }
        }
    }
}

impl Mixture {
    pub(super) fn state(&self, index: usize, ket: &mut [Complex64]) {
        if self.vectors.is_empty() {
            ket.fill(Complex64::default());
            ket[index].real = 1.0;
        } else {
            let dimension = ket.len();
            for (entry, column) in ket
                .iter_mut()
                .zip(self.vectors[index..].iter().step_by(dimension))
            {
                *entry = *column;
            }
        }
    }
}
