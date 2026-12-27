// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use super::{
    BuildError, BuildResult, KernelBuilder, LineKind, LineState, Tone, ToneOrigin, Waveform,
};
use crate::{LineRole, target::LinearDrive};

#[derive(Clone, Copy)]
pub(super) struct AreaIntent {
    // A combination can hold rotations for more than one physical carrier or rate.
    carrier: Option<i64>,
    rate: Option<f64>,
    scalable: bool,
    peak: Option<(f64, f64)>,
}

impl LinearDrive {
    pub(super) fn rate(self, [lower, upper]: [i64; 2]) -> f64 {
        if self.ladder && upper == lower + 1 {
            self.scale * (upper as f64).sqrt()
        } else {
            self.scale
        }
    }
}

impl KernelBuilder<'_> {
    fn area_intent(&self, id: i64) -> Option<AreaIntent> {
        self.diagnostics.as_ref()?.area_intents.get(&id).copied()
    }

    pub(super) fn record_area_intent(
        &mut self,
        waveform: Waveform,
        carrier: i64,
        rate: f64,
        peak: Option<(f64, f64)>,
    ) -> Waveform {
        self.diagnostics
            .get_or_insert_with(Default::default)
            .area_intents
            .insert(
                waveform.value.id,
                AreaIntent {
                    carrier: Some(carrier),
                    rate: Some(rate),
                    scalable: true,
                    peak,
                },
            );
        waveform
    }

    pub(super) fn carry_area_intent(
        &mut self,
        source: i64,
        result: i64,
        keeps_scaling: bool,
        keeps_peak: bool,
    ) {
        if let Some(diagnostics) = &mut self.diagnostics {
            if let Some(mut intent) = diagnostics.area_intents.get(&source).copied() {
                intent.scalable &= keeps_scaling;
                if !keeps_peak {
                    intent.peak = None;
                }
                diagnostics.area_intents.insert(result, intent);
            }
        }
    }

    pub(super) fn combine_area_intents(
        &mut self,
        left: i64,
        right: i64,
        result: i64,
        keeps_scaling: bool,
    ) {
        let Some(diagnostics) = &mut self.diagnostics else {
            return;
        };
        let left = diagnostics.area_intents.get(&left).copied();
        let right = diagnostics.area_intents.get(&right).copied();
        let intent = match (left, right) {
            (Some(left), Some(right)) => {
                let rate = left.rate.filter(|rate| Some(*rate) == right.rate);
                AreaIntent {
                    carrier: left
                        .carrier
                        .filter(|carrier| Some(*carrier) == right.carrier),
                    rate,
                    scalable: keeps_scaling && rate.is_some() && left.scalable && right.scalable,
                    peak: None,
                }
            }
            (Some(intent), None) | (None, Some(intent)) => AreaIntent {
                scalable: false,
                peak: None,
                ..intent
            },
            (None, None) => return,
        };
        diagnostics.area_intents.insert(result, intent);
    }

    pub(super) fn reject_area_on_non_drive(&self, waveform: i64) -> BuildResult<()> {
        if self.area_intent(waveform).is_some() {
            return Err(BuildError::InvalidInput(
                "an area waveform can only play on a drive line",
            ));
        }
        Ok(())
    }

    fn area_broadcast_members(&self, line: LineState) -> Option<&[i64]> {
        let LineKind::Qudit(anchor, LineRole::Drive, number) = line.kind else {
            return None;
        };
        self.broadcast_drive_lines
            .iter()
            .find_map(|(members, &(placement, _))| {
                (members[0] == anchor && placement == number).then_some(members.as_slice())
            })
    }

    fn area_drive_reaches(&self, line: LineState, carrier: i64) -> bool {
        match self.area_broadcast_members(line) {
            Some(members) => members.binary_search(&carrier).is_ok(),
            None => {
                matches!(line.kind, LineKind::Qudit(qudit, LineRole::Drive, _) if qudit == carrier)
            }
        }
    }

    pub(super) fn dedicated_area_carrier(&self, line: LineState) -> BuildResult<i64> {
        if self.area_broadcast_members(line).is_some() {
            return Err(BuildError::InvalidInput(
                "select a physical carrier with area_pulse_for_qudit for a broadcast drive line",
            ));
        }
        match line.kind {
            LineKind::Qudit(carrier, LineRole::Drive, _) => Ok(carrier),
            _ => Err(BuildError::InvalidInput(
                "an area waveform can only play on a drive line",
            )),
        }
    }

    pub(super) fn area_drive_response(
        &self,
        line: LineState,
        tone: Tone,
        carrier: i64,
    ) -> BuildResult<(LinearDrive, f64)> {
        if !self.area_drive_reaches(line, carrier) {
            return Err(BuildError::InvalidInput(
                "the drive line does not reach the selected physical carrier",
            ));
        }
        let (source, transition) = match self.tones[tone.index].origin {
            ToneOrigin::DriveLine(index) => (self.lines[index], None),
            ToneOrigin::DriveTransition(qudit, transition) if qudit == carrier => {
                (line, Some(transition))
            }
            ToneOrigin::Explicit => (line, None),
            _ => {
                return Err(BuildError::InvalidInput(
                    "an area waveform needs a drive tone of its physical carrier",
                ));
            }
        };
        if !self.area_drive_reaches(source, carrier) {
            return Err(BuildError::InvalidInput(
                "an area waveform needs a drive tone of its physical carrier",
            ));
        }
        let LineKind::Qudit(anchor, LineRole::Drive, number) = source.kind else {
            unreachable!("drive tone's source is a drive line")
        };
        let target = self.target.ok_or(BuildError::Calibration(
            "an area waveform needs the quantum system's linear Rabi rate",
        ))?;
        let drive = target.linear_drive(carrier).ok_or(BuildError::Calibration(
            "an area waveform needs the selected physical carrier's linear Rabi rate",
        ))?;
        let default_transition = target
            .line_tones(carrier, LineRole::Drive)
            .ok_or(BuildError::Calibration(
                "the target needs drive transition tones",
            ))?
            .default_transition;
        let (default_transition, scale) = if self.area_broadcast_members(source).is_some() {
            let scale = usize::try_from(number)
                .ok()
                .filter(|_| default_transition == [0, 1])
                .and_then(|number| target.broadcast_drive_calibration(anchor, number))
                .ok_or(BuildError::Calibration(
                    "an area waveform needs a broadcast line calibrated for its default transition",
                ))?;
            ([0, 1], scale)
        } else if source.custom_drive {
            let named = usize::try_from(number)
                .ok()
                .and_then(|number| target.named_drive_specification(carrier, number))
                .ok_or(BuildError::Calibration(
                    "an area waveform needs a dedicated calibrated drive line",
                ))?;
            (
                named.transition.unwrap_or(default_transition),
                named
                    .amplitude_scale_rad_per_ns
                    .filter(|_| named.transition.is_some() || default_transition == [0, 1]),
            )
        } else {
            (default_transition, None)
        };
        let transition = transition.unwrap_or(default_transition);
        let rate = scale
            .filter(|_| transition == default_transition)
            .unwrap_or_else(|| drive.rate(transition));
        if !rate.is_finite() || rate == 0.0 {
            return Err(BuildError::Calibration(
                "an area waveform needs a finite nonzero linear Rabi rate",
            ));
        }
        Ok((drive, rate))
    }

    #[track_caller]
    pub(super) fn retarget_area_waveform(
        &mut self,
        line: LineState,
        tone: Tone,
        waveform: Waveform,
        id: i64,
    ) -> BuildResult<i64> {
        let Some(intent) = self.area_intent(id) else {
            return Ok(id);
        };
        let carrier = intent
            .carrier
            .filter(|&carrier| self.area_drive_reaches(line, carrier))
            .ok_or(BuildError::InvalidInput(
                "an area waveform must play on the drive line of its physical carrier",
            ))?;
        let (_, rate) = self.area_drive_response(line, tone, carrier)?;
        if intent.rate == Some(rate) {
            return Ok(id);
        }
        let prior = intent
            .rate
            .filter(|_| intent.scalable)
            .ok_or(BuildError::InvalidInput(
                "an area waveform with mixed terms or rates cannot be moved to another Rabi rate",
            ))?;
        let factor = prior / rate;
        if !factor.is_finite() || factor == 0.0 {
            return Err(BuildError::Calibration(
                "retargeting an area waveform needs a finite nonzero Rabi-rate ratio",
            ));
        }
        if intent
            .peak
            .is_some_and(|(peak, ceiling)| peak * factor.abs() > ceiling)
        {
            return Err(BuildError::InvalidInput(
                "retargeting an area waveform would exceed its amplitude ceiling",
            ));
        }
        let scaled = self.wf_scale(waveform, factor)?;
        Ok(self
            .record_area_intent(scaled, carrier, rate, None)
            .value
            .id)
    }
}
