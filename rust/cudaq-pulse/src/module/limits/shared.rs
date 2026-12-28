// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use super::{ControllerLimitReport, Module, WaveformMemoryScope};
use crate::{
    Error, Pulse,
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
        if max_frequencies.is_none() && memory.is_none() {
            return Ok(report);
        }
        let outputs = SharedOutputs::new(&limits);
        if outputs.labels.is_empty() {
            return Ok(report);
        }
        let detail = self.summary_detail(true, false)?;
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
        let mut pulses = vec![Vec::new(); outputs.labels.len()];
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
        for (label, pulses) in outputs.labels.iter().zip(pulses) {
            if let Some(most) = max_frequencies {
                check_frequencies(&mut report, label, &pulses, own_carriers, most);
            }
            if let Some(most) = memory {
                let used = waveform_samples(&detail, &pulses, num, den)?;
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

struct SharedOutputs {
    labels: Vec<String>,
    locations: BTreeMap<(bool, i64, usize), usize>,
}

impl SharedOutputs {
    fn new(limits: &Value) -> Self {
        let mut labels = Vec::new();
        let mut locations = BTreeMap::new();
        let name = limits["model"].as_str().filter(|name| !name.is_empty());
        let controller = name.map_or_else(
            || "controllers[0]".into(),
            |name| format!("controllers[0] ({name})"),
        );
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
                    labels.push(format!(
                        "the {role} line of qudits {ranges} ({controller}.{field}[{position}])"
                    ));
                }
                for qudit in qudits {
                    let place = places.entry(qudit).or_insert(0usize);
                    if is_shared {
                        locations.insert((readout, qudit, *place), labels.len() - 1);
                    }
                    *place += 1;
                }
            }
        }
        Self { labels, locations }
    }
}
