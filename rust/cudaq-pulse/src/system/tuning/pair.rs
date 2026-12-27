// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{collections::BTreeMap, fmt};

use super::{TransmonCircuit, TuningError};
use crate::{formatting::PythonFloat, system::dressing};

/// Two transmon circuits coupled through charge, with level states ordered as `(a, b)`.
#[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair.md")]
#[derive(Clone, Debug, PartialEq)]
pub struct ChargeCoupledPair {
    a: TransmonCircuit,
    b: TransmonCircuit,
    g_c_hz: f64,
    level_count: usize,
}

impl ChargeCoupledPair {
    /// Set the charge-coupling strength and number of levels retained per circuit.
    pub fn new(
        a: TransmonCircuit,
        b: TransmonCircuit,
        g_c_hz: f64,
        level_count: usize,
    ) -> Result<Self, TuningError> {
        if !(1..=dressing::TRANSMON_CHARGE_STATES).contains(&level_count) {
            return Err(TuningError::InvalidLevelCount(level_count));
        }
        if !g_c_hz.is_finite() {
            return Err(TuningError::NonfiniteChargeCoupling);
        }
        Ok(Self {
            a,
            b,
            g_c_hz,
            level_count,
        })
    }

    /// Circuit for the first coordinate of a product state.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/a.md")]
    pub fn a(&self) -> &TransmonCircuit {
        &self.a
    }

    /// Circuit for the second coordinate of a product state.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/b.md")]
    pub fn b(&self) -> &TransmonCircuit {
        &self.b
    }

    /// Charge-coupling strength in hertz.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/g_c_hz.md")]
    pub fn g_c_hz(&self) -> f64 {
        self.g_c_hz
    }

    /// Number of retained levels per circuit.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/level_count.md")]
    pub fn level_count(&self) -> usize {
        self.level_count
    }

    /// Pair Hamiltonian in hertz, with row `a * level_count + b` for state `(a, b)`.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/hamiltonian.md")]
    pub fn hamiltonian(&self, flux_a: f64, flux_b: f64) -> Result<Vec<Vec<f64>>, TuningError> {
        let (a, b) = self.energies(flux_a, flux_b)?;
        dressing::transmon_pair_hamiltonian(a, b, self.g_c_hz, self.level_count).map_err(spectrum)
    }

    /// Dressed energy at each product state, assigned by largest overlap.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/dressed_spectrum.md")]
    pub fn dressed_spectrum(
        &self,
        flux_a: f64,
        flux_b: f64,
    ) -> Result<BTreeMap<(usize, usize), f64>, TuningError> {
        let n = self.level_count;
        Ok(self
            .spectrum(flux_a, flux_b)?
            .into_iter()
            .enumerate()
            .map(|(index, energy)| ((index / n, index % n), energy))
            .collect())
    }

    /// Exchange strength of the single-excitation manifold at the given fluxes.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/j_qq_hz.md")]
    pub fn j_qq_hz(&self, flux_a: f64, flux_b: f64) -> Result<f64, TuningError> {
        let a = self.a.charge_matrix(flux_a, 2)?;
        let b = self.b.charge_matrix(flux_b, 2)?;
        Ok(self.g_c_hz * a[0][1] * b[0][1])
    }

    /// Exchange strength when the two circuits are tuned to the given 0–1 frequencies.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/exchange_hz.md")]
    pub fn exchange_hz(&self, f01_a_hz: f64, f01_b_hz: f64) -> Result<f64, TuningError> {
        self.j_qq_hz(
            self.a.flux_for_f01(f01_a_hz, 1e-9)?,
            self.b.flux_for_f01(f01_b_hz, 1e-9)?,
        )
    }

    /// Static ZZ, computed as E11 − E10 − E01 + E00.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/idle_zz_hz.md")]
    pub fn idle_zz_hz(&self, flux_a: f64, flux_b: f64) -> Result<f64, TuningError> {
        self.require_levels(2)?;
        let levels = self.spectrum(flux_a, flux_b)?;
        let n = self.level_count;
        Ok(levels[n + 1] - levels[n] - levels[1] + levels[0])
    }

    /// Dressed energy difference E11 − E02.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/gap_11_02_hz.md")]
    pub fn gap_11_02_hz(&self, flux_a: f64, flux_b: f64) -> Result<f64, TuningError> {
        self.require_levels(3)?;
        let levels = self.spectrum(flux_a, flux_b)?;
        Ok(levels[self.level_count + 1] - levels[2])
    }

    /// Splitting of the two eigenstates that overlap most with the 11 and 02 states.
    #[doc = include_str!("../../python_links/system/tuning/ChargeCoupledPair/splitting_11_02_hz.md")]
    pub fn splitting_11_02_hz(&self, flux_a: f64, flux_b: f64) -> Result<f64, TuningError> {
        self.require_levels(3)?;
        let (a, b) = self.energies(flux_a, flux_b)?;
        dressing::transmon_pair_splitting(a, b, self.g_c_hz, self.level_count).map_err(spectrum)
    }

    fn energies(&self, flux_a: f64, flux_b: f64) -> Result<((f64, f64), (f64, f64)), TuningError> {
        Ok((
            (self.a.ec_hz(), self.a.ej_hz(flux_a)?),
            (self.b.ec_hz(), self.b.ej_hz(flux_b)?),
        ))
    }

    fn spectrum(&self, flux_a: f64, flux_b: f64) -> Result<Vec<f64>, TuningError> {
        let (a, b) = self.energies(flux_a, flux_b)?;
        dressing::transmon_pair_spectrum(a, b, self.g_c_hz, self.level_count).map_err(spectrum)
    }

    fn require_levels(&self, minimum: usize) -> Result<(), TuningError> {
        if self.level_count < minimum {
            return Err(TuningError::InvalidLevelCount(self.level_count));
        }
        Ok(())
    }
}

impl fmt::Display for ChargeCoupledPair {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "ChargeCoupledPair(a={}, b={}, g_c_hz={}, level_count={})",
            self.a,
            self.b,
            PythonFloat(self.g_c_hz),
            self.level_count
        )
    }
}

fn spectrum(error: dressing::SpectrumError) -> TuningError {
    TuningError::Spectrum(error.to_string())
}
