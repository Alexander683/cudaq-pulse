// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{
    cmp::Reverse,
    collections::{BTreeMap, BTreeSet, BinaryHeap},
};

use serde_json::Value;

use super::{ControllerLimitReport, Module, WaveformMemoryScope};
use crate::{
    Detail, Error, Pulse, PulseKind,
    compiler::waveform_samples,
    export::LineRole,
    system::{ControllerConfiguration, controller_ratio},
    target::line_carriers,
};

impl Module {
    pub(crate) fn check_shared_output_capacity(
        &self,
        configuration: ControllerConfiguration<'_>,
        clock_ghz: f64,
        own_carriers: bool,
    ) -> Result<ControllerLimitReport, Error> {
        let limits = configuration.as_dict();
        let max_frequencies = limits["max_frequencies_per_line"].as_u64();
        let memory = (WaveformMemoryScope::from_value(&limits["waveform_memory"])
            .unwrap_or_default()
            == WaveformMemoryScope::PerLine)
            .then(|| limits["waveform_memory_samples"].as_u64())
            .flatten();
        let mut report = ControllerLimitReport {
            violation_count: 0,
            violations: Vec::new(),
            unresolved: Vec::new(),
            needs_summary: false,
        };
        let outputs = SharedOutputs::new(&limits);
        if outputs.lines.is_empty() {
            return Ok(report);
        }
        let detail = self.summary_detail(true, true)?;
        let allocated = self.allocated_lines()?;
        let groups = allocated
            .iter()
            .map(|line| {
                if line.role == LineRole::Coupling {
                    return None;
                }
                outputs
                    .locations
                    .get(&(line.role == LineRole::Readout, line.qudits[0], line.place))
                    .copied()
            })
            .collect::<Vec<_>>();
        let mut handles = vec![0; outputs.lines.len()];
        let mut order = Vec::new();
        for &group in groups.iter().flatten() {
            if handles[group] == 0 {
                order.push(group);
            }
            handles[group] += 1;
        }
        let mut pulses = vec![Vec::new(); outputs.lines.len()];
        for pulse in &detail.pulses {
            if let Some(group) = pulse
                .line
                .and_then(|line| groups.get(line).copied().flatten())
                && pulse.start_cycles.is_some()
                && pulse.duration_cycles.is_some()
            {
                pulses[group].push(pulse);
            }
        }
        let [num, den] = if memory.is_some() {
            let controller_ghz = limits["clock_ghz"].as_f64().unwrap_or(clock_ghz);
            let rate = limits["sample_rate_ghz"].as_f64().unwrap_or(controller_ghz);
            controller_ratio(rate, controller_ghz).ok_or(Error::UnsupportedControllerReport(
                "shared waveform memory requires a sample rate with a controller-cycle ratio",
            ))?
        } else {
            [1, 1]
        };
        for group in order {
            let output = &outputs.lines[group];
            let label = &output.label;
            let pulses = &pulses[group];
            if handles[group] > 1 {
                check_active_tones(&mut report, &detail, output, pulses)?;
            }
            if let Some(most) = max_frequencies {
                check_frequencies(&mut report, label, pulses, own_carriers, most);
            }
            if let Some(most) = memory {
                let used = waveform_samples(&detail, pulses, num, den)?;
                if used > most {
                    report.violations.push(format!(
                        "{label}: its waveforms take {used} samples; the controller's waveform memory holds {most} per line",
                    ));
                }
            }
        }
        report.violation_count = report.violations.len() as u64;
        Ok(report)
    }
}

fn check_active_tones(
    report: &mut ControllerLimitReport,
    detail: &Detail,
    output: &SharedOutput,
    pulses: &[&Pulse],
) -> Result<(), Error> {
    let rolled = pulses.iter().any(|pulse| !pulse.iteration.is_empty());
    if rolled
        || pulses.iter().any(|pulse| {
            !pulse.conditions.is_empty()
                || detail.event_segment(pulse.index) != Some(0)
                || pulse.start_cycles.is_none()
                || pulse.duration_cycles.is_none()
        })
    {
        report
            .unresolved
            .push(format!("{}: concurrent tones", output.label));
        report.needs_summary |= rolled;
        return Ok(());
    }
    let mut played = Vec::with_capacity(pulses.len());
    for &pulse in pulses {
        if let Some((start, duration)) = pulse.start_cycles.zip(pulse.duration_cycles) {
            let end = start
                .checked_add(duration)
                .ok_or(Error::UnsupportedControllerReport(
                    "shared tone end overflows",
                ))?;
            played.push((start, end, pulse));
        }
    }
    played.sort_unstable_by_key(|&(start, _, pulse)| (start, pulse.index));
    let mut active = BinaryHeap::<Reverse<(i64, usize)>>::new();
    let mut first = None;
    let mut count = 0;
    for (index, &(start, end, pulse)) in played.iter().enumerate() {
        while active.peek().is_some_and(|Reverse((end, _))| *end <= start) {
            active.pop();
        }
        if active.len() >= output.tones {
            count += 1;
            first.get_or_insert_with(|| {
                let mut previous = active
                    .iter()
                    .map(|&Reverse((_, position))| position)
                    .collect::<Vec<_>>();
                previous.sort_unstable();
                let mut kinds = BTreeSet::new();
                let qudits = previous
                    .into_iter()
                    .map(|position| played[position].2)
                    .chain(std::iter::once(pulse))
                    .map(|pulse| {
                        kinds.insert(match pulse.kind {
                            PulseKind::Drive => "drives",
                            PulseKind::Probe => "probes",
                            PulseKind::Readout => "readouts",
                        });
                        pulse.qudit.unwrap_or(-1).to_string()
                    })
                    .collect::<Vec<_>>()
                    .join(", ");
                let kinds = kinds.into_iter().collect::<Vec<_>>().join(" and ");
                format!(
                    "{} plays {} tones at once from cycle {start} (the {kinds} of qudits {qudits})",
                    output.label,
                    active.len() + 1
                )
            });
        }
        active.push(Reverse((end, index)));
    }
    if let Some(first) = first {
        let again = match count - 1 {
            0 => String::new(),
            1 => ", and does so 1 more time".to_owned(),
            more => format!(", and does so {more} more times"),
        };
        report.violations.push(format!(
            "{first}{again}; it plays at most {} (max_concurrent_tones): play some after the others end (a sync of their lines between them), or raise its max_concurrent_tones",
            output.tones
        ));
    }
    Ok(())
}

fn check_frequencies(
    report: &mut ControllerLimitReport,
    label: &str,
    pulses: &[&Pulse],
    own_carriers: bool,
    most: u64,
) {
    let tones = pulses
        .iter()
        .filter_map(|pulse| {
            let hz = pulse.frequency_hz?;
            let carrier = if own_carriers { pulse.qudit } else { None };
            Some((carrier, if hz == 0.0 { 0 } else { hz.to_bits() }))
        })
        .collect::<BTreeSet<_>>()
        .len() as u64;
    if tones > most {
        report.violations.push(format!(
            "{label}: {tones} tone frequencies; the controller holds {most} per line",
        ));
    } else {
        let unknown = pulses
            .iter()
            .filter(|pulse| pulse.frequency_hz.is_none())
            .count() as u64;
        if tones.saturating_add(unknown) > most {
            report.unresolved.push(format!("{label}: tone frequencies"));
        }
    }
}

struct SharedOutput {
    label: String,
    tones: usize,
}

struct SharedOutputs {
    lines: Vec<SharedOutput>,
    locations: BTreeMap<(bool, i64, usize), usize>,
}

impl SharedOutputs {
    fn new(limits: &Value) -> Self {
        let mut lines = Vec::new();
        let mut locations = BTreeMap::new();
        for (role, readout) in [("drive", false), ("readout", true)] {
            let field = format!("{role}_lines");
            let mut places = BTreeMap::new();
            for (position, line) in limits[&field].as_array().into_iter().flatten().enumerate() {
                let mut qudits = line_carriers(line).collect::<Vec<_>>();
                let is_shared = qudits.len() > 1 && line["broadcast"] != true;
                if is_shared {
                    qudits.sort_unstable();
                    let ranges = qudits
                        .chunk_by(|&left, &right| left.checked_add(1) == Some(right))
                        .map(|run| match run {
                            [only] => only.to_string(),
                            [first, .., last] => format!("{first}..{last}"),
                            [] => unreachable!("carrier ranges are nonempty"),
                        })
                        .collect::<Vec<_>>()
                        .join(", ");
                    let label = format!(
                        "the {role} line of qudits {ranges} (controllers[0].{field}[{position}])"
                    );
                    let tones = line["max_concurrent_tones"]
                        .as_u64()
                        .and_then(|tones| usize::try_from(tones).ok())
                        .unwrap_or(1);
                    lines.push(SharedOutput { label, tones });
                }
                for qudit in qudits {
                    let place = places.entry(qudit).or_insert(0usize);
                    if is_shared {
                        locations.insert((readout, qudit, *place), lines.len() - 1);
                    }
                    *place += 1;
                }
            }
        }
        Self { lines, locations }
    }
}
