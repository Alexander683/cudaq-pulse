// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::{BTreeMap, BTreeSet};

use num_bigint::BigInt;
use num_rational::BigRational;
use num_traits::{Signed, Zero};
use serde_json::Value;

use super::Scheduled;
use crate::{
    Error, EventKind, EventTable, Time, TimingBreak, controller::Shot, system::QuantumSystem,
    units::limit_denominator,
};

/// Reset requested between successive shots.
#[derive(Clone, Debug, Default, PartialEq)]
pub enum ShotReset {
    /// The program performs its own reset.
    #[default]
    None,
    /// Give the device a fixed time to reset.
    Wait(Time),
    /// Wait for every used qudit's excited population to come within this
    /// fraction of its thermal population, starting fully excited.
    Relax { residual: f64 },
}

/// Timing options for one shot of a concrete program.
#[derive(Clone, Debug, Default)]
pub struct ShotTimingOptions<'a> {
    pub reset: ShotReset,
    /// Supply policies in target controller order. By default the policies
    /// come from the system used to construct the target.
    pub controller_shots: Option<&'a [Option<Shot>]>,
}

/// Exact parts of a bounded shot, including any rounding to a controller period.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShotTiming {
    /// Latest program or acquisition end, including the acquisition stop tail.
    pub program: Time,
    /// Reset requested by the caller.
    pub reset: Time,
    /// Resonator depletion time that extends beyond the requested reset.
    pub depletion: Time,
    /// Overhead of the controller that takes the longest to finish.
    pub overhead: Time,
    /// Result transfer time of the same controller.
    pub transfer: Time,
    /// Number of readout and acquisition results across the measured branches.
    pub readouts: u64,
    /// Common controller shot period, when declared.
    pub period: Option<Time>,
    pub total: Time,
}

#[derive(Clone, Debug)]
struct RelaxationQudit {
    label: String,
    t1_us: f64,
    thermal_population: f64,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct ShotHardware {
    shots: Vec<Option<Shot>>,
    owners: BTreeMap<i64, usize>,
    depletion_ns: Vec<f64>,
    relaxation: BTreeMap<i64, RelaxationQudit>,
}

impl ShotHardware {
    pub(crate) fn from_target(control: &Value, depletion_ns: &[f64]) -> Option<Self> {
        let count = control["controllers"].as_array().map_or(0, Vec::len);
        if count == 0 && depletion_ns.is_empty() {
            return None;
        }
        let owners = control["line_owners"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|row| row["role"].as_str() == Some("readout"))
            .filter_map(|row| {
                let index = usize::try_from(row["controller"].as_u64()?).ok()?;
                Some((row["qudit"].as_i64()?, index))
            })
            .collect();
        Some(Self {
            shots: vec![None; count],
            owners,
            depletion_ns: depletion_ns.to_vec(),
            relaxation: BTreeMap::new(),
        })
    }

    pub(crate) fn set_system(&mut self, system: &QuantumSystem) {
        for (index, shot) in self.shots.iter_mut().enumerate() {
            *shot = system.controller_shot(index);
        }
        self.relaxation = system
            .qudits()
            .iter()
            .map(|(&index, qudit)| {
                let t1_us = qudit.t1_us.as_f64().unwrap_or_else(|| {
                    qudit
                        .t1_us
                        .as_object()
                        .into_iter()
                        .flat_map(|rates| rates.values())
                        .filter_map(Value::as_f64)
                        .fold(0.0, f64::max)
                });
                (
                    index,
                    RelaxationQudit {
                        label: qudit.label.clone(),
                        t1_us,
                        thermal_population: qudit.thermal_population,
                    },
                )
            })
            .collect();
    }

    pub(crate) fn has_relaxation(&self) -> bool {
        !self.relaxation.is_empty()
    }

    fn reset_time(&self, reset: &ShotReset, qudits: BTreeSet<i64>) -> Result<BigRational, Error> {
        match reset {
            ShotReset::None => Ok(BigRational::zero()),
            ShotReset::Wait(time) => {
                let ns = time.exact_ns();
                if ns.is_negative() {
                    return Err(invalid("reset must be a finite time, 0 or more"));
                }
                Ok(ns)
            }
            ShotReset::Relax { residual } => {
                if !(0.0 < *residual && *residual < 1.0) {
                    return Err(invalid("relaxation residual must be between 0 and 1"));
                }
                let mut longest = 0.0_f64;
                for qudit in qudits {
                    let relaxation = self.relaxation.get(&qudit);
                    let Some(model) = relaxation.filter(|value| value.t1_us > 0.0) else {
                        let label = relaxation
                            .map(|value| value.label.as_str())
                            .filter(|label| !label.is_empty());
                        let name = label.map_or_else(|| format!("qudit {qudit}"), str::to_owned);
                        return Err(invalid(format!("{name} has no T1 for a relaxation reset")));
                    };
                    let excited = 1.0 - model.thermal_population;
                    if excited > *residual {
                        longest = longest.max(model.t1_us * 1e3 * (excited / residual).ln());
                    }
                }
                float_time(longest)
            }
        }
    }

    fn depletion(&self, qudit: Option<i64>) -> f64 {
        qudit
            .and_then(|qudit| usize::try_from(qudit).ok())
            .and_then(|qudit| self.depletion_ns.get(qudit))
            .copied()
            .unwrap_or(0.0)
    }
}

impl Scheduled {
    /// Time of one bounded shot, with the requested reset and controller policy.
    pub fn shot_duration(&self, options: &ShotTimingOptions<'_>) -> Result<Time, Error> {
        self.shot_timing(options).map(|timing| timing.total)
    }

    /// Report the program, reset, depletion, result handling and common period
    /// of a shot. Retained loops are counted without expanding their rounds.
    pub fn shot_timing(&self, options: &ShotTimingOptions<'_>) -> Result<ShotTiming, Error> {
        let fallback = ShotHardware::default();
        let hardware = self.shot_hardware.as_deref().unwrap_or(&fallback);
        let shots = options.controller_shots.unwrap_or(&hardware.shots);
        if shots.len() != hardware.shots.len() {
            return Err(invalid(
                "shot settings must match the target's controller count",
            ));
        }
        let timing = self.timing()?;
        let scheduled_end = self.duration_cycles()?;
        let Some(latest) = timing.latest_end_cycles(scheduled_end)? else {
            let point = timing
                .breaks
                .iter()
                .find(|point| point.max_duration_cycles.is_none());
            let where_ = point.and_then(|point| point.site).map_or_else(
                || "an unbounded wait".into(),
                |site| format!("an unbounded wait at kernel site {site}"),
            );
            return Err(invalid(format!(
                "the program has no latest end, so no longest shot ({where_})"
            )));
        };
        let events = self.events(-1)?;
        let mut readouts = readouts(&events)?;
        let mut end = latest;
        if readouts.has_probe {
            for window in self.acquisition_windows()? {
                let stop = self
                    .acquisition_timing
                    .stop_after(window.latest_end_cycles()?)?;
                end = end.max(stop);
                let trips = count_rounds(window.rounds.iter().map(|round| round.trips))?;
                add_count(&mut readouts.counts, window.qudit, trips)?;
            }
        }
        let mut qudits = BTreeSet::new();
        if matches!(options.reset, ShotReset::Relax { .. }) {
            qudits.extend(
                events
                    .qudits_by_line
                    .iter()
                    .copied()
                    .filter(|qudit| *qudit >= 0),
            );
            qudits.extend(self.shot_qudits.as_deref().into_iter().flatten().copied());
        }
        let reset = hardware.reset_time(&options.reset, qudits)?;
        let per_cycle = float_time(self.clock_ghz)?.recip();
        let program = &per_cycle * BigInt::from(end);
        let mut depletion = BigRational::zero();
        for readout in &readouts.ops {
            let ns = hardware.depletion(readout.qudit);
            if ns > 0.0 {
                let end = readout.end_with_waits(&readouts.waits, &timing.breaks)?;
                depletion =
                    depletion.max(&per_cycle * BigInt::from(end) + float_time(ns)? - &program);
            }
        }
        let count = combine_counts(readouts.counts.values().copied())?;
        let (overhead, transfer) = completion(shots, &readouts.counts, &hardware.owners, count)?;
        let periods = shots
            .iter()
            .flatten()
            .filter_map(|shot| shot.options().period)
            .collect::<Vec<_>>();
        let period = common_period(&periods, self.clock_ghz, &per_cycle)?;
        let mut total = &program + reset.clone().max(depletion.clone()) + &overhead + &transfer;
        if let Some(period) = &period {
            total = (&total / period).ceil() * period;
        }
        Ok(ShotTiming {
            program: time(program)?,
            reset: time(reset.clone())?,
            depletion: time((depletion - reset).max(BigRational::zero()))?,
            overhead: time(overhead)?,
            transfer: time(transfer)?,
            readouts: count,
            period: period.map(time).transpose()?,
            total: time(total)?,
        })
    }
}

fn invalid(reason: impl Into<String>) -> Error {
    Error::InvalidShotTiming(reason.into())
}

fn float_time(value: f64) -> Result<BigRational, Error> {
    BigRational::from_float(value).ok_or_else(|| invalid("shot timing is not finite"))
}

fn time(ns: BigRational) -> Result<Time, Error> {
    Time::from_exact(ns).map_err(|error| invalid(error.to_string()))
}

fn count_rounds(rounds: impl IntoIterator<Item = i64>) -> Result<u64, Error> {
    rounds.into_iter().try_fold(1_u64, |count, trips| {
        u64::try_from(trips)
            .ok()
            .and_then(|trips| count.checked_mul(trips))
            .ok_or_else(|| invalid("shot result count overflows"))
    })
}

fn add_count(
    counts: &mut BTreeMap<Option<i64>, u64>,
    qudit: Option<i64>,
    count: u64,
) -> Result<(), Error> {
    let accumulated = counts.entry(qudit).or_default();
    *accumulated = accumulated
        .checked_add(count)
        .ok_or_else(|| invalid("shot result count overflows"))?;
    Ok(())
}

fn combine_counts(counts: impl IntoIterator<Item = u64>) -> Result<u64, Error> {
    counts.into_iter().try_fold(0_u64, |sum, count| {
        sum.checked_add(count)
            .ok_or_else(|| invalid("shot result count overflows"))
    })
}

fn completion(
    shots: &[Option<Shot>],
    counts: &BTreeMap<Option<i64>, u64>,
    owners: &BTreeMap<i64, usize>,
    total_count: u64,
) -> Result<(BigRational, BigRational), Error> {
    let mut longest = (BigRational::zero(), BigRational::zero());
    for (index, shot) in shots.iter().enumerate() {
        let Some(shot) = shot else { continue };
        let count = if shots.len() == 1 {
            total_count
        } else {
            combine_counts(counts.iter().filter_map(|(&qudit, &count)| {
                (owners.get(&qudit?) == Some(&index)).then_some(count)
            }))?
        };
        let overhead = float_time(shot.options().overhead)?;
        let transfer = float_time(shot.options().result_transfer)? * BigInt::from(count);
        if &overhead + &transfer > &longest.0 + &longest.1 {
            longest = (overhead, transfer);
        }
    }
    Ok(longest)
}

fn common_period(
    periods: &[f64],
    clock_ghz: f64,
    per_cycle: &BigRational,
) -> Result<Option<BigRational>, Error> {
    let Some(first) = periods.first() else {
        return Ok(None);
    };
    if periods.iter().all(|period| period == first) {
        return float_time(*first).map(Some);
    }
    let clock = limit_denominator(float_time(clock_ghz)?, 1_000_000);
    let mut common_cycles = BigRational::zero();
    for &period in periods {
        let cycles = limit_denominator(float_time(period)?, 1_000_000) * &clock;
        if cycles.is_zero() {
            return Err(invalid(
                "shot period is too short to resolve on the program clock",
            ));
        }
        common_cycles = if common_cycles.is_zero() {
            cycles
        } else {
            // The ratio's reduced denominator is the first multiple of the
            // current period that is also a whole number of the new period.
            let ratio = &common_cycles / cycles;
            &common_cycles * ratio.denom()
        };
    }
    if !common_cycles.is_integer() {
        return Err(invalid(format!(
            "the controllers' shot periods meet every {common_cycles} cycles, not a whole number of program-clock cycles"
        )));
    }
    Ok(Some(common_cycles * per_cycle))
}

#[derive(Default)]
struct Readouts {
    counts: BTreeMap<Option<i64>, u64>,
    ops: Vec<Readout>,
    waits: Vec<Wait>,
    has_probe: bool,
}

struct Readout {
    qudit: Option<i64>,
    line: i64,
    start: i64,
    end: i64,
}

struct Wait {
    line: i64,
    start: i64,
    length: i64,
    trips: Vec<i64>,
    shifts: Vec<Option<i64>>,
}

fn readouts(events: &EventTable) -> Result<Readouts, Error> {
    if !events.definitions.is_empty()
        && events.events()[events.root_events().len()..].iter().any(|event| {
            matches!(&event.kind, EventKind::Timed {kind, ..} if kind == "readout" || kind == "probe")
        })
    {
        return Err(invalid("shot timing cannot count readouts inside retained calls"));
    }
    let mut result = Readouts::default();
    let mut loops: Vec<(usize, i64)> = Vec::new();
    let mut index = 0;
    let root = events.root_events();
    while let Some(event) = root.get(index) {
        while loops.last().is_some_and(|&(end, _)| end <= index) {
            loops.pop();
        }
        index += 1;
        match &event.kind {
            EventKind::Loop { trips } => {
                if *trips > 0 {
                    loops.push((event.subtree_end, *trips));
                } else {
                    index = event.subtree_end;
                }
            }
            EventKind::Timed {
                kind,
                line,
                qudit,
                duration_cycles: Some(length),
            } => {
                let Some(start) = event.start_cycles else {
                    continue;
                };
                if kind != "wait" && kind != "readout" && kind != "probe" {
                    continue;
                }
                if loops.len() != event.shifts.len() {
                    return Err(invalid("shot event has inconsistent loop shifts"));
                }
                let trips = loops.iter().map(|&(_, trips)| trips);
                if kind == "wait" {
                    result.waits.push(Wait {
                        line: *line,
                        start,
                        length: *length,
                        trips: trips.collect(),
                        shifts: event.shifts.clone(),
                    });
                    continue;
                }
                if kind == "readout" {
                    add_count(&mut result.counts, *qudit, count_rounds(trips.clone())?)?;
                } else {
                    result.has_probe = true;
                }
                let last_start = trips
                    .zip(&event.shifts)
                    .try_fold(start, |start, (trips, shift)| {
                        let more = shift.unwrap_or_default().max(0).checked_mul(trips - 1)?;
                        start.checked_add(more)
                    })
                    .ok_or_else(|| invalid("readout loop time overflows"))?;
                let end = last_start
                    .checked_add(*length)
                    .ok_or_else(|| invalid("readout end overflows"))?;
                result.ops.push(Readout {
                    qudit: *qudit,
                    line: *line,
                    start: last_start,
                    end,
                });
            }
            _ => {}
        }
    }
    Ok(result)
}

impl Readout {
    fn end_with_waits(&self, waits: &[Wait], breaks: &[TimingBreak]) -> Result<i64, Error> {
        let mut end = self.end;
        for point in breaks {
            let first = point.first_start_cycles.unwrap_or_default();
            if first > self.start || !point.held_lines.contains(&self.line) {
                continue;
            }
            let shift = point
                .max_duration_cycles
                .unwrap_or(point.min_duration_cycles)
                - point.min_duration_cycles;
            let trips =
                u64::try_from(point.trips).map_err(|_| invalid("invalid wait trip count"))?;
            let mut preceding = 0_u64;
            if point.cause == "wait" {
                for wait in waits.iter().filter(|wait| {
                    Some(wait.line) == point.line_or_link
                        && wait.length == point.min_duration_cycles
                        && wait.start >= first
                }) {
                    let count = rounds_before(
                        i128::from(wait.start),
                        &wait.trips,
                        &wait.shifts,
                        i128::from(self.start),
                    )?;
                    preceding = preceding.saturating_add(count);
                }
            }
            let applicable = if preceding == 0 {
                trips
            } else {
                trips.min(preceding)
            };
            end = shift
                .checked_mul(applicable as i64)
                .and_then(|more| end.checked_add(more))
                .ok_or_else(|| invalid("readout end with timing breaks overflows"))?;
        }
        Ok(end)
    }
}

fn rounds_before(
    start: i128,
    trips: &[i64],
    shifts: &[Option<i64>],
    until: i128,
) -> Result<u64, Error> {
    if start >= until {
        return Ok(0);
    }
    let Some((&first, remaining)) = trips.split_first() else {
        return Ok(1);
    };
    let step = i128::from(shifts[0].unwrap_or_default());
    if remaining.is_empty() {
        let count = if step > 0 {
            ((until - start - 1) / step + 1).min(i128::from(first))
        } else {
            i128::from(first)
        };
        return Ok(count as u64);
    }
    // Match the reference bound on walking nested outer iterations. Their
    // inner loop is counted arithmetically whenever the outer walk is bounded.
    let outer = trips[..trips.len() - 1]
        .iter()
        .fold(1_u64, |product, trips| {
            product.saturating_mul(*trips as u64)
        });
    if outer > 100_000 {
        return count_rounds(trips.iter().copied());
    }
    (0..first).try_fold(0_u64, |count, round| {
        let at = start + i128::from(round) * step;
        count
            .checked_add(rounds_before(at, remaining, &shifts[1..], until)?)
            .ok_or_else(|| invalid("shot wait count overflows"))
    })
}
