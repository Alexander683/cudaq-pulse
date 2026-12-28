// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{collections::BTreeSet, f64::consts::TAU};

use cudaq_pulse_sys::cqp_final_drive_tone;
use serde::Deserialize;

use super::CpuProgramOptions;
use crate::{Error, Module, Scheduled, export::ExportOptions};

const MAX_PATHS: usize = 1024;

#[derive(Deserialize)]
struct FlatLine {
    role: String,
    qudit: i64,
    #[serde(default)]
    qudits: Vec<i64>,
    native_frequency_hz: Option<f64>,
}

impl FlatLine {
    fn reaches(&self, qudit: i64) -> bool {
        if self.qudits.is_empty() {
            self.qudit == qudit
        } else {
            self.qudits.contains(&qudit)
        }
    }

    fn native_frequency(&self) -> Result<f64, Error> {
        self.native_frequency_hz.ok_or(Error::InvalidNativeOutput {
            operation: "read drive lines for gate metrics",
            reason: "missing native drive frequency",
        })
    }
}

#[derive(Deserialize)]
struct FlatLines {
    lines: Vec<FlatLine>,
}

/// Derive the rotation from each carrier's simulation frame to its final drive tone.
/// Returns one angle in radians per requested mode, in mode order. Carriers without
/// a drive line have zero rotation. The schedule must support the flat controller
/// walk, with statically known tones that agree on every measurement path.
pub fn gate_reference_turns(
    program: &Scheduled,
    options: &CpuProgramOptions<'_>,
) -> Result<Vec<f64>, Error> {
    if options.window_ns.is_some() {
        return Err(Error::UnsupportedGateMetrics(
            "gate_error, leakage and pauli_error read one whole run of the program, and this \
             result was simulated up to t_end; read them on a result simulated without t_end"
                .into(),
        ));
    }
    let target = program.target();
    let export = program.export_v1(&ExportOptions::new("gate metrics", target), None)?;
    let parsed: FlatLines =
        serde_json::from_slice(&export).map_err(|_| Error::InvalidNativeOutput {
            operation: "read drive lines for gate metrics",
            reason: "invalid flat controller line metadata",
        })?;
    let mut roots = BTreeSet::new();
    let lines: Vec<_> = parsed
        .lines
        .into_iter()
        .filter(|line| line.role == "drive" && roots.insert(line.qudit))
        .collect();
    if lines.is_empty() {
        return Ok(vec![0.0; options.modes.len()]);
    }
    let duration_ns = program.duration()?.as_nanoseconds();
    let phases = final_phases(program.simulation_module(), &lines, duration_ns)?;
    let frequencies = if options.qudit_frequency_hz.is_empty() {
        target.qudit_frequencies_hz()
    } else {
        options.qudit_frequency_hz
    };
    options
        .modes
        .iter()
        .map(|&qudit| {
            let Some((line, phase)) = lines
                .iter()
                .zip(&phases)
                .find(|(line, _)| line.reaches(qudit))
            else {
                return Ok(0.0);
            };
            let own = usize::try_from(qudit)
                .ok()
                .and_then(|index| frequencies.get(index))
                .filter(|frequency| frequency.is_finite())
                .ok_or_else(|| {
                    Error::InvalidSimulationInput(format!(
                        "gate metrics need a finite simulation frame frequency for carrier {qudit}"
                    ))
                })?;
            Ok(TAU * (own - line.native_frequency()?) * (duration_ns * 1e-9) - phase)
        })
        .collect()
}

fn phases_at_end(
    lines: &[FlatLine],
    tones: &[cqp_final_drive_tone],
    duration_ns: f64,
) -> Result<Vec<f64>, Error> {
    lines
        .iter()
        .map(|line| {
            let Some(tone) = tones.iter().find(|tone| tone.qudit == line.qudit) else {
                return Ok(0.0);
            };
            if !tone.frequency_hz.is_finite() || !tone.phase_rad.is_finite() {
                return Err(Error::UnsupportedGateMetrics(format!(
                    "the program sets the tone of qudit {}'s drive line to a value known only at run time, \
                     so its tone at the end is not known; gate_error, leakage and pauli_error read programs \
                     whose tones are known when they compile",
                    line.qudit
                )));
            }
            let elapsed = duration_ns - tone.at_ns;
            let turned = TAU * (tone.frequency_hz - line.native_frequency()?) * elapsed * 1e-9;
            Ok(tone.phase_rad + turned)
        })
        .collect()
}

fn final_phases(module: &Module, lines: &[FlatLine], duration_ns: f64) -> Result<Vec<f64>, Error> {
    let (branches, tones) = module.final_drive_tones(&[])?;
    if !branches {
        return phases_at_end(lines, &tones, duration_ns);
    }

    let mut pending = vec![Vec::<Vec<i64>>::new()];
    let mut checked = 0;
    let mut first = None::<Vec<f64>>;
    while let Some(entries) = pending.pop() {
        let path: Vec<_> = entries.iter().map(Vec::as_slice).collect();
        if let Some(stop) = module.next_measurement(&path)? {
            if checked + pending.len() + 2 > MAX_PATHS {
                return Err(Error::UnsupportedGateMetrics(format!(
                    "the program has more than {MAX_PATHS} paths of measurement outcomes, more than \
                     gate_error, leakage and pauli_error walk to check that its drive lines' tones \
                     end one way, and a tone change of one of those lines lies where an outcome decides"
                )));
            }
            let mut row = Vec::with_capacity(stop.iteration.len() + 2);
            row.push(stop.index);
            row.extend(stop.iteration);
            for outcome in [1, 0] {
                let mut next = entries.clone();
                let mut readout = row.clone();
                readout.push(outcome);
                next.push(readout);
                pending.push(next);
            }
            continue;
        }

        let (_, tones) = module.final_drive_tones(&path)?;
        let phases = phases_at_end(lines, &tones, duration_ns)?;
        checked += 1;
        if let Some(reference) = &first {
            for ((&other, &phase), line) in reference.iter().zip(&phases).zip(lines) {
                let difference = ((other - phase) % TAU).abs();
                if difference.min(TAU - difference) > 1e-9 {
                    return Err(Error::UnsupportedGateMetrics(format!(
                        "the program changes the tone of qudit {}'s drive line on a branch of a measurement, so \
                         its tone at the end depends on the outcomes; gate_error, leakage and pauli_error read \
                         programs whose tones end one way",
                        line.qudit
                    )));
                }
            }
        } else {
            first = Some(phases);
        }
    }
    first.ok_or(Error::InvalidNativeOutput {
        operation: "read final drive tones",
        reason: "no outcome path",
    })
}
