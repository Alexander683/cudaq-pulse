// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::fmt;

use super::TuningError;
use crate::{
    formatting::{PythonFloat, PythonString},
    system::{
        dressing,
        measurement::{Circuit, invert_flux},
    },
};

/// An asymmetric-SQUID transmon in the charge basis.
#[doc = include_str!("../../python_links/system/tuning/TransmonCircuit.md")]
#[derive(Clone, Debug, PartialEq)]
pub struct TransmonCircuit {
    circuit: Circuit,
    label: String,
}

impl TransmonCircuit {
    /// Validate the charging energy, maximum Josephson energy, and asymmetry.
    pub fn new(
        ec_hz: f64,
        ej_max_hz: f64,
        asymmetry: f64,
        label: impl Into<String>,
    ) -> Result<Self, TuningError> {
        Ok(Self {
            circuit: validated_circuit(ec_hz, ej_max_hz, asymmetry)?,
            label: label.into(),
        })
    }

    /// Charging energy in hertz.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/ec_hz.md")]
    pub fn ec_hz(&self) -> f64 {
        self.circuit.ec_hz
    }

    /// Maximum Josephson energy in hertz.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/ej_max_hz.md")]
    pub fn ej_max_hz(&self) -> f64 {
        self.circuit.ej_max_hz
    }

    /// Asymmetry of the junction energies.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/asymmetry.md")]
    pub fn asymmetry(&self) -> f64 {
        self.circuit.asymmetry
    }

    /// Name of the circuit, if specified.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/label.md")]
    pub fn label(&self) -> &str {
        &self.label
    }

    /// Josephson energy in hertz at an absolute flux in flux quanta.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/ej_hz.md")]
    pub fn ej_hz(&self, flux: f64) -> Result<f64, TuningError> {
        let energy = self.circuit.josephson_energy(flux);
        if !energy.is_finite() {
            return Err(TuningError::InvalidFluxParameter("flux"));
        }
        Ok(energy)
    }

    /// Energies relative to the ground state and matrix elements of charge.
    /// The sign of each eigenvector makes adjacent charge elements nonnegative.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/eigensystem.md")]
    pub fn eigensystem(
        &self,
        flux: f64,
        level_count: usize,
    ) -> Result<(Vec<f64>, Vec<Vec<f64>>), TuningError> {
        if !(1..=dressing::TRANSMON_CHARGE_STATES).contains(&level_count) {
            return Err(TuningError::InvalidLevelCount(level_count));
        }
        dressing::transmon_charge_data(self.ec_hz(), self.ej_hz(flux)?, level_count)
            .map_err(spectrum)
    }

    /// Charge matrix of the lowest `level_count` levels.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/charge_matrix.md")]
    pub fn charge_matrix(
        &self,
        flux: f64,
        level_count: usize,
    ) -> Result<Vec<Vec<f64>>, TuningError> {
        self.eigensystem(flux, level_count)
            .map(|(_, charge)| charge)
    }

    /// Frequency of the 0–1 transition at the given flux.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/f01_hz.md")]
    pub fn f01_hz(&self, flux: f64) -> Result<f64, TuningError> {
        dressing::transmon_transition(self.ec_hz(), self.ej_hz(flux)?)
            .map(|row| row.0)
            .map_err(spectrum)
    }

    /// Frequency of the 1–2 transition at the given flux.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/f12_hz.md")]
    pub fn f12_hz(&self, flux: f64) -> Result<f64, TuningError> {
        let [first, second] =
            dressing::transmon_energies(self.ec_hz(), self.ej_hz(flux)?).map_err(spectrum)?;
        Ok(second - first)
    }

    /// Frequency of the 1–2 transition minus the 0–1 frequency.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/anharmonicity_hz.md")]
    pub fn anharmonicity_hz(&self, flux: f64) -> Result<f64, TuningError> {
        dressing::transmon_tuning(self.ec_hz(), self.ej_hz(flux)?)
            .map(|row| row.1)
            .map_err(spectrum)
    }

    /// Estimate the curvature of the 0–1 frequency with a central difference.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/flux_curvature_hz.md")]
    pub fn flux_curvature_hz(&self, flux: f64, step: f64) -> Result<f64, TuningError> {
        if !step.is_finite() || step <= 0.0 {
            return Err(TuningError::InvalidFluxParameter("step"));
        }
        Ok(
            (self.f01_hz(flux + step)? - 2.0 * self.f01_hz(flux)? + self.f01_hz(flux - step)?)
                / step.powi(2),
        )
    }

    /// Find the flux between 0 and 1/2 giving the requested 0–1 frequency.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/flux_for_f01.md")]
    pub fn flux_for_f01(&self, f01_hz: f64, tolerance: f64) -> Result<f64, TuningError> {
        invert(|flux| self.f01_hz(flux), f01_hz, tolerance)
    }

    /// Find the flux between 0 and 1/2 giving the requested 1–2 frequency.
    #[doc = include_str!("../../python_links/system/tuning/TransmonCircuit/flux_for_f12.md")]
    pub fn flux_for_f12(&self, f12_hz: f64, tolerance: f64) -> Result<f64, TuningError> {
        invert(|flux| self.f12_hz(flux), f12_hz, tolerance)
    }
}

impl fmt::Display for TransmonCircuit {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "TransmonCircuit(ec_hz={}, ej_max_hz={}, asymmetry={}, label={})",
            PythonFloat(self.ec_hz()),
            PythonFloat(self.ej_max_hz()),
            PythonFloat(self.asymmetry()),
            PythonString(self.label())
        )
    }
}

pub(super) fn validated_circuit(
    ec_hz: f64,
    ej_max_hz: f64,
    asymmetry: f64,
) -> Result<Circuit, TuningError> {
    for (field, valid) in [
        ("ec_hz", ec_hz.is_finite() && ec_hz > 0.0),
        ("ej_max_hz", ej_max_hz.is_finite() && ej_max_hz > 0.0),
        ("asymmetry", (0.0..=1.0).contains(&asymmetry)),
    ] {
        if !valid {
            return Err(TuningError::InvalidFluxParameter(field));
        }
    }
    Ok(Circuit {
        ec_hz,
        ej_max_hz,
        asymmetry,
    })
}

fn invert(
    frequency: impl Fn(f64) -> Result<f64, TuningError>,
    hz: f64,
    tolerance: f64,
) -> Result<f64, TuningError> {
    if !tolerance.is_finite() || tolerance <= 0.0 {
        return Err(TuningError::InvalidFluxParameter("tol"));
    }
    invert_flux(frequency, hz, tolerance)?.ok_or(TuningError::FrequencyOutsideRange(hz))
}

fn spectrum(error: dressing::SpectrumError) -> TuningError {
    TuningError::Spectrum(error.to_string())
}
