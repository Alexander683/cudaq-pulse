// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use serde::Serialize;

use super::{ConfiguredControllerLimitReport, LaneSummary, Target};

const CONTROLLER: &str = "controllers[0]";

/// The required or allowed value of a schedule resource.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(untagged)]
#[non_exhaustive]
pub enum ScheduleLimitValue {
    /// A whole resource count.
    Count(u64),
    /// A signed number of clock cycles.
    Cycles(i64),
    /// A continuous resource value, such as amplitude.
    Scalar(f64),
}

/// Violations grouped by controller, limit, and schedule line.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[non_exhaustive]
pub struct ScheduleLimitViolation {
    /// Controller or control-system label named by the diagnostic.
    #[serde(rename = "where")]
    pub location: Option<String>,
    /// Name of the configuration field defining the limit.
    pub limit: Option<&'static str>,
    /// Affected line in the scheduled module, when reported.
    pub line: Option<i64>,
    /// Number of violations represented by this row.
    pub count: u64,
    /// Most extreme required resource value in this group.
    pub value: Option<ScheduleLimitValue>,
    /// Configured bound that corresponds to the reported value.
    pub bound: Option<ScheduleLimitValue>,
    /// Unit of both the measured value and bound.
    pub unit: Option<&'static str>,
    /// First offending cycle, when reported.
    pub cycle: Option<i64>,
}

impl ScheduleLimitViolation {
    fn numeric(
        location: &str,
        limit: &'static str,
        unit: &'static str,
        value: ScheduleLimitValue,
        bound: ScheduleLimitValue,
    ) -> Self {
        Self {
            location: Some(location.to_owned()),
            limit: Some(limit),
            count: 1,
            value: Some(value),
            bound: Some(bound),
            unit: Some(unit),
            line: None,
            cycle: None,
        }
    }

    fn unclassified() -> Self {
        Self {
            location: None,
            limit: None,
            count: 1,
            value: None,
            bound: None,
            unit: None,
            line: None,
            cycle: None,
        }
    }

    fn merge(&mut self, other: Self) {
        self.count = self.count.saturating_add(other.count);
        if let Some(cycle) = other.cycle {
            self.cycle = Some(self.cycle.map_or(cycle, |first| first.min(cycle)));
        }
        if let (Some(value), Some(bound)) = (other.value, other.bound) {
            if self
                .value
                .zip(self.bound)
                .is_none_or(|(old, old_bound)| further_over(value, bound, old, old_bound))
            {
                self.value = Some(value);
                self.bound = Some(bound);
            }
        }
    }
}

fn further_over(
    value: ScheduleLimitValue,
    bound: ScheduleLimitValue,
    current: ScheduleLimitValue,
    current_bound: ScheduleLimitValue,
) -> bool {
    use ScheduleLimitValue::{Count, Cycles, Scalar};

    match (value, bound, current, current_bound) {
        (Count(a), Count(b), Count(c), Count(d)) => a.abs_diff(b) > c.abs_diff(d),
        (Cycles(a), Cycles(b), Cycles(c), Cycles(d)) => a.abs_diff(b) > c.abs_diff(d),
        (Scalar(a), Scalar(b), Scalar(c), Scalar(d)) => (a - b).abs() > (c - d).abs(),
        _ => false,
    }
}

pub(super) fn exceeded(
    target: &Target,
    report: &ConfiguredControllerLimitReport,
    drive: LaneSummary,
    readout: LaneSummary,
) -> Vec<ScheduleLimitViolation> {
    let mut groups = Vec::new();
    let mut index = 0;
    let mut samples = report.sampled_pulse_lengths.iter().peekable();
    while let Some(message) = report.violations.get(index) {
        if let Some(batch) = samples.peek()
            && batch.samples.start == index
        {
            for row in &batch.exceeded {
                use ScheduleLimitValue::Count;
                let mut entry = ScheduleLimitViolation::numeric(
                    row.controller.as_deref().unwrap_or(CONTROLLER),
                    row.bound.limit_name(),
                    "cycles",
                    Count(row.duration_cycles),
                    Count(row.bound.cycles()),
                );
                entry.line = Some(row.line);
                entry.cycle = Some(row.first_cycle);
                entry.count = row.count;
                add_group(&mut groups, entry);
            }
            index = batch.samples.end;
            samples.next();
            continue;
        }
        add_group(
            &mut groups,
            diagnostic_entry(target, message).unwrap_or_else(ScheduleLimitViolation::unclassified),
        );
        index += 1;
    }
    for (lane, kind, limit) in [
        (drive, "drives", "max_concurrent_drives"),
        (readout, "readouts", "max_concurrent_readouts"),
    ] {
        if let (Some(peak), Some(most), Some(first)) =
            (lane.peak, lane.most, lane.first_violation_cycle)
        {
            use ScheduleLimitValue::Count;
            let mut row = ScheduleLimitViolation::numeric(
                "control system",
                limit,
                kind,
                Count(peak as u64),
                Count(most as u64),
            );
            row.cycle = Some(first);
            add_group(&mut groups, row);
        }
    }
    groups
}

fn add_group(groups: &mut Vec<ScheduleLimitViolation>, row: ScheduleLimitViolation) {
    if let Some(group) = groups.iter_mut().find(|group| {
        group.location == row.location && group.limit == row.limit && group.line == row.line
    }) {
        group.merge(row);
    } else {
        groups.push(row);
    }
}

fn diagnostic_entry(target: &Target, message: &str) -> Option<ScheduleLimitViolation> {
    // A split program's textual diagnostics identify its piece before its controller.
    let message = message
        .strip_prefix("program ")
        .and_then(|text| text.split_once(": "))
        .filter(|(index, _)| index.parse::<usize>().is_ok())
        .map_or(message, |(_, text)| text);
    let controllers = target.export_control_system()["controllers"].as_array();
    let (location, message) = controllers
        .into_iter()
        .flatten()
        .filter_map(|controller| controller["name"].as_str())
        .find_map(|name| {
            let suffix = message.strip_prefix(name)?.strip_prefix(": ")?;
            Some((name, suffix))
        })
        .unwrap_or((CONTROLLER, message));
    let (line, message) = if let Some(message) = message.strip_prefix("line ") {
        let (label, body) = message.split_once(": ")?;
        (Some(label.split_whitespace().next()?.parse().ok()?), body)
    } else {
        (None, message)
    };
    if let Some((readout, free)) = message.split_once(" starts before the detector is free at ") {
        use ScheduleLimitValue::Cycles;
        let start = readout.rsplit_once(" at ")?.1.parse().ok()?;
        let free = free.split_whitespace().next()?.parse().ok()?;
        let mut row = ScheduleLimitViolation::numeric(
            location,
            "detector_recovery_cycles",
            "cycles",
            Cycles(start),
            Cycles(free),
        );
        row.cycle = Some(start);
        return Some(row);
    }
    let (measured, configured) = message.split_once("; ")?;
    let mut row = numeric_entry(location, measured, configured)?;
    row.line = line;
    Some(row)
}

fn numeric_entry(
    location: &str,
    measured: &str,
    configured: &str,
) -> Option<ScheduleLimitViolation> {
    use ScheduleLimitValue::{Count, Cycles, Scalar};

    let count = |limit, unit, value: &str, bound: &str| {
        Some(ScheduleLimitViolation::numeric(
            location,
            limit,
            unit,
            Count(first_integer(value)?),
            Count(first_integer(bound)?),
        ))
    };
    if let Some((value, context)) = measured.split_once(" instructions")
        && matches!(context, "" | ", a rolled loop's body counted once")
        && let Some(bound) = configured.strip_prefix("the controller holds at most ")
    {
        return count("max_instructions", "instructions", value, bound);
    }
    let timed = |limit, cycle, value, bound| {
        let mut row = ScheduleLimitViolation::numeric(
            location,
            limit,
            "cycles",
            Cycles(value),
            Cycles(bound),
        );
        row.cycle = Some(cycle);
        row
    };
    if let Some((value, _)) = measured.split_once(" drives and readouts") {
        let bound = configured
            .strip_prefix("the controller holds at most ")
            .or_else(|| configured.strip_prefix("the controller plays at most "))?;
        return count("max_pulses", "pulses", value, bound);
    }
    if let Some(value) = measured.strip_suffix(" tone frequencies") {
        let bound = configured
            .strip_prefix("the controller holds ")?
            .strip_suffix(" per line")?;
        return count("max_frequencies_per_line", "tones", value, bound);
    }
    if let Some(value) = measured
        .strip_prefix("its waveforms take ")
        .and_then(|value| value.strip_suffix(" samples"))
    {
        let (_, bound) = configured.split_once("waveform memory holds ")?;
        return count("waveform_memory_samples", "samples", value, bound);
    }
    if let Some((pulse, value)) = measured.split_once(" lasts ") {
        let (limit, bound) = if let Some(bound) =
            configured.strip_prefix("the controller plays none shorter than ")
        {
            ("min_pulse_cycles", bound)
        } else {
            (
                "max_pulse_cycles",
                configured.strip_prefix("the controller plays none longer than ")?,
            )
        };
        let cycle = pulse.rsplit_once(" at ")?.1.parse().ok()?;
        let mut row = count(limit, "cycles", value, bound)?;
        row.cycle = Some(cycle);
        return Some(row);
    }
    if let Some((pulse, amplitude)) = measured.split_once(" peaks at amplitude ") {
        let bound = configured.strip_prefix("the controller plays at most ")?;
        let mut row = ScheduleLimitViolation::numeric(
            location,
            "max_amplitude",
            "amplitude",
            Scalar(amplitude.parse().ok()?),
            Scalar(bound.split_whitespace().next()?.parse().ok()?),
        );
        row.cycle = Some(pulse.rsplit_once(" at ")?.1.parse().ok()?);
        return Some(row);
    }
    if let Some((pulse, history)) = measured.split_once(" starts ") {
        let (distance, _) = history.split_once(" cycles after the ")?;
        let (_, bound) = configured
            .strip_prefix("the controller needs exactly ")?
            .split_once(" or at least ")?;
        return Some(timed(
            "min_idle_cycles",
            pulse.rsplit_once(" at ")?.1.parse().ok()?,
            distance.parse().ok()?,
            i64::try_from(first_integer(bound)?).ok()?,
        ));
    }
    if let Some((pulse, readout)) = measured.split_once(" depends on the ") {
        let start: i64 = pulse.rsplit_once(" at ")?.1.parse().ok()?;
        let end = readout.rsplit_once(" ending at ")?.1.parse().ok()?;
        let bound = configured
            .strip_prefix("the controller needs ")?
            .split_once(" cycles of feedback latency")?
            .0
            .parse()
            .ok()?;
        return Some(timed(
            "feedback_latency_cycles",
            start,
            start.checked_sub(end)?,
            bound,
        ));
    }
    None
}

fn first_integer(text: &str) -> Option<u64> {
    let end = text
        .find(|character: char| !character.is_ascii_digit())
        .unwrap_or(text.len());
    text[..end].parse().ok()
}
