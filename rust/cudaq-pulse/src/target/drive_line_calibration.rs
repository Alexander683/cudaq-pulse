// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{
    collections::BTreeSet,
    f64::consts::{FRAC_PI_2, PI},
};

use serde::Deserialize;

use super::Target;
use crate::{DragCalibration, Gate, GateCalibration, units::gaussian_area_ns};

#[derive(Deserialize)]
struct LineCalibration {
    gate: Gate,
    transition: Option<[i64; 2]>,
    duration_ns: Option<f64>,
    sigma_ns: Option<f64>,
    amplitude: Option<f64>,
    area_rad: Option<f64>,
    #[serde(default)]
    beta_ns: f64,
    phase_rad: Option<f64>,
}

impl Target {
    pub(crate) fn drive_line_gate_calibration(
        &self,
        qudit: i64,
        number: i64,
        gate: Gate,
        transition: [i64; 2],
    ) -> Result<Option<GateCalibration>, &'static str> {
        let [lower, upper] = transition;
        if !self.data.has_drive_line_calibrations || lower < 0 || upper <= lower {
            return Ok(None);
        }
        let Ok(number) = usize::try_from(number) else {
            return Ok(None);
        };
        let Some(line) = self.drive_lines_on(qudit).nth(number) else {
            return Ok(None);
        };
        if line["qudit"].as_i64() != Some(qudit) {
            return Ok(None);
        }
        let raw = &line["calibrations"];
        if raw.is_null() {
            return Ok(None);
        }
        let entries = Vec::<LineCalibration>::deserialize(raw)
            .map_err(|_| "the drive line has an invalid calibration record")?;
        if entries.is_empty() {
            return Ok(None);
        }
        let addressed = if line["transition"].is_null() {
            [0, 1]
        } else {
            <[i64; 2]>::deserialize(&line["transition"])
                .map_err(|_| "the drive line has an invalid transition")?
        };
        let mut keys = BTreeSet::new();
        for entry in &entries {
            let [lower, upper] = entry.transition.unwrap_or(addressed);
            if lower < 0 || upper <= lower || matches!(entry.gate, Gate::Cz | Gate::Readout) {
                return Err("the drive line has an invalid calibration gate or transition");
            }
            if !keys.insert((entry.gate, [lower, upper])) {
                return Err("the drive line publishes a gate calibration twice");
            }
        }
        let published = |gate| {
            entries.iter().find(|entry| {
                entry.gate == gate && entry.transition.unwrap_or(addressed) == transition
            })
        };
        if let Some(default_phase) = gate.default_virtual_phase() {
            let phase_rad = match published(gate) {
                Some(entry) => entry
                    .phase_rad
                    .ok_or("a virtual phase calibration needs a phase")?,
                None => default_phase,
            };
            return if phase_rad.is_finite() {
                Ok(Some(GateCalibration::VirtualZ { phase_rad }))
            } else {
                Err("the drive line has an invalid virtual phase calibration")
            };
        }
        let selected = published(gate).map(|entry| (entry, 1.0, 0.0));
        let selected = selected.or_else(|| match gate {
            Gate::X90 => published(Gate::X).map(|entry| (entry, 0.5, 0.0)),
            Gate::Y => published(Gate::X).map(|entry| (entry, 1.0, FRAC_PI_2)),
            Gate::Y90 => published(Gate::X90)
                .map(|entry| (entry, 1.0, FRAC_PI_2))
                .or_else(|| published(Gate::X).map(|entry| (entry, 0.5, FRAC_PI_2))),
            _ => None,
        });
        let Some((entry, amplitude_scale, phase_offset)) = selected else {
            return Ok(None);
        };
        let scale = line["amplitude_scale_rad_per_ns"]
            .as_f64()
            .or_else(|| self.linear_drive(qudit).map(|drive| drive.scale));
        let pulse = entry.drag(scale, amplitude_scale, phase_offset)?;
        Ok(Some(GateCalibration::Drag(pulse)))
    }
}

impl LineCalibration {
    fn drag(
        &self,
        rabi_rate: Option<f64>,
        amplitude_scale: f64,
        phase_offset: f64,
    ) -> Result<DragCalibration, &'static str> {
        let duration_ns = self
            .duration_ns
            .filter(|ns| ns.is_finite() && *ns > 0.0)
            .ok_or("a drive line calibration needs a positive duration")?;
        let sigma_ns = self
            .sigma_ns
            .filter(|ns| ns.is_finite() && *ns > 0.0)
            .ok_or("a drive line calibration needs a positive Gaussian width")?;
        let amplitude = match (self.amplitude, self.area_rad) {
            (Some(amplitude), None) => amplitude,
            (Some(_), Some(_)) => {
                return Err("a drive line calibration can state either amplitude or area");
            }
            (None, area_rad) => {
                let rate = rabi_rate.filter(|rate| rate.is_finite() && *rate > 0.0)
                    .ok_or("the target needs a Rabi rate for a drive line calibration without amplitude")?;
                let default_area = if matches!(self.gate, Gate::X90 | Gate::Y90) {
                    FRAC_PI_2
                } else {
                    PI
                };
                area_rad.unwrap_or(default_area) / (rate * gaussian_area_ns(duration_ns, sigma_ns))
            }
        } * amplitude_scale;
        let phase_rad = self.phase_rad.unwrap_or(0.0) + phase_offset;
        if ![amplitude, self.beta_ns, phase_rad]
            .into_iter()
            .all(f64::is_finite)
        {
            return Err("the drive line has a nonfinite waveform calibration");
        }
        Ok(DragCalibration {
            duration_ns,
            sigma_ns,
            amplitude,
            beta_ns: self.beta_ns,
            phase_rad,
            phase_rotation: (phase_rad != 0.0).then(|| [phase_rad.cos(), phase_rad.sin()]),
        })
    }
}
