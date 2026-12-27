// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{collections::BTreeMap, fmt};

use serde::Deserialize;
use serde_json::Value;

use super::Scheduled;
use crate::{LineGrid, LineRole, Target};

/// Invalid controller clock metadata in a scheduled program's target.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct ClockPlanError(&'static str);

impl fmt::Display for ClockPlanError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for ClockPlanError {}

/// A controller's clock relative to the program clock.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ControllerClock<'a> {
    name: &'a str,
    clock_ghz: f64,
    ratio: [u64; 2],
    grid_cycles: u64,
}

impl ControllerClock<'_> {
    /// The controller's label within the clock plan.
    pub fn name(&self) -> &str {
        self.name
    }

    /// Clock rate in gigahertz.
    pub fn clock_ghz(&self) -> f64 {
        self.clock_ghz
    }

    /// Controller cycles per program cycle as a numerator and denominator.
    pub fn ratio(&self) -> [u64; 2] {
        self.ratio
    }

    /// Program cycles between the controller's permitted start times.
    pub fn grid_cycles(&self) -> u64 {
        self.grid_cycles
    }

    /// Convert program cycles to controller cycles, rounding up.
    /// Returns `None` if the result exceeds the signed cycle range.
    pub fn own(&self, cycles: i64) -> Option<i64> {
        let numerator = i128::from(cycles) * i128::from(self.ratio[0]);
        let denominator = i128::from(self.ratio[1]);
        let rounded =
            numerator.div_euclid(denominator) + i128::from(numerator.rem_euclid(denominator) != 0);
        i64::try_from(rounded).ok()
    }
}

/// The clocks of a scheduled program and the controllers that play its lines.
#[derive(Debug)]
pub struct ClockPlan<'a> {
    target: &'a Target,
    controllers: Vec<ControllerClock<'a>>,
    reference_clock_ghz: Option<f64>,
    owners: Option<BTreeMap<(LineRole, i64), usize>>,
    common_grid_cycles: u64,
    readout_latency_cycles: Option<i64>,
}

impl Scheduled {
    /// Return the scheduled controller clocks when the target defines a separate grid or
    /// reference clock.
    #[doc = include_str!("../python_links/compiler/Scheduled/clocks.md")]
    pub fn clocks(&self) -> Result<Option<ClockPlan<'_>>, ClockPlanError> {
        ClockPlan::from_target(self.target())
    }
}

impl<'a> ClockPlan<'a> {
    fn from_target(target: &'a Target) -> Result<Option<Self>, ClockPlanError> {
        let control = target.export_control_system();
        let rows = control["controllers"]
            .as_array()
            .ok_or(ClockPlanError("expected an array of controller records"))?;
        let reference = &control["reference_clock_ghz"];
        let reference_clock_ghz = if reference.is_null() {
            None
        } else {
            Some(required_clock(reference)?)
        };
        let program = target.clock_ghz();
        let multi = rows.len() > 1;
        let mut controllers = rows
            .iter()
            .map(|row| controller_clock(row, program, multi))
            .collect::<Result<Vec<_>, _>>()?;
        if reference_clock_ghz.is_none()
            && controllers
                .iter()
                .all(|clock| clock.ratio == [1, 1] && clock.grid_cycles == 1)
        {
            return Ok(None);
        }
        if controllers.is_empty() {
            controllers.push(ControllerClock {
                name: "controller",
                clock_ghz: program,
                ratio: [1, 1],
                grid_cycles: 1,
            });
        }
        let common_grid_cycles = controllers
            .iter()
            .try_fold(1, |common, clock| {
                (common / gcd(common, clock.grid_cycles)).checked_mul(clock.grid_cycles)
            })
            .ok_or(ClockPlanError("the common controller grid is too large"))?;
        let owners = multi
            .then(|| read_owners(control, controllers.len()))
            .transpose()?;
        Ok(Some(Self {
            target,
            controllers,
            reference_clock_ghz,
            owners,
            common_grid_cycles,
            readout_latency_cycles: (!rows.is_empty())
                .then(|| target.schedule_settings().readout_latency_cycles),
        }))
    }

    /// The program clock in gigahertz.
    pub fn program_ghz(&self) -> f64 {
        self.target.clock_ghz()
    }

    /// Controller clocks in target order.
    pub fn controllers(&self) -> &[ControllerClock<'a>] {
        &self.controllers
    }

    /// The shared reference clock, when specified.
    pub fn reference_clock_ghz(&self) -> Option<f64> {
        self.reference_clock_ghz
    }

    /// Controller indices by line role and physical carrier for multiple controllers.
    pub fn owners(&self) -> Option<&BTreeMap<(LineRole, i64), usize>> {
        self.owners.as_ref()
    }

    /// Scheduler feedback latency in program cycles when a controller is present.
    pub fn readout_latency_cycles(&self) -> Option<i64> {
        self.readout_latency_cycles
    }

    /// The clock for a line's controller, with the first controller as the fallback.
    pub fn controller_of(&self, role: LineRole, qudit: i64) -> &ControllerClock<'a> {
        let index = self
            .owners
            .as_ref()
            .and_then(|owners| owners.get(&(role, qudit)));
        &self.controllers[index.copied().unwrap_or(0)]
    }

    /// The program cycles between permitted start times for the line.
    /// An unassigned line uses the common grid when several controllers are present.
    pub fn grid_of(&self, role: LineRole, qudit: i64) -> u64 {
        self.owners
            .as_ref()
            .map_or(self.controllers[0].grid_cycles, |owners| {
                owners
                    .get(&(role, qudit))
                    .map_or(self.common_grid_cycles, |&index| {
                        self.controllers[index].grid_cycles
                    })
            })
    }

    /// Return a physical line's grid and samples per program cycle from the target.
    pub fn line_grid(&self, role: LineRole, qudit: i64) -> Option<LineGrid> {
        self.target.line_grid(qudit, role)
    }

    /// The least common multiple of the controllers' grids, in program cycles.
    pub fn lcm(&self) -> u64 {
        self.common_grid_cycles
    }

    /// Start uncertainty in nanoseconds by controller, optionally with skew in its own cycles.
    pub fn start_uncertainty_ns(
        &self,
        skew_cycles: Option<&BTreeMap<String, i64>>,
    ) -> BTreeMap<&str, f64> {
        self.controllers
            .iter()
            .map(|clock| (clock.name, self.start_uncertainty(clock, skew_cycles)))
            .collect()
    }

    /// Start uncertainty added to a budget between two controller labels, in nanoseconds.
    /// Returns `None` if either of two different labels is unknown.
    pub fn budget_uncertainty_ns(
        &self,
        from: &str,
        to: &str,
        skew_cycles: Option<&BTreeMap<String, i64>>,
    ) -> Option<f64> {
        if from == to {
            return Some(0.0);
        }
        let from = self.controllers.iter().find(|clock| clock.name == from)?;
        let to = self.controllers.iter().find(|clock| clock.name == to)?;
        Some(self.start_uncertainty(from, skew_cycles) + self.start_uncertainty(to, skew_cycles))
    }

    fn start_uncertainty(
        &self,
        clock: &ControllerClock<'_>,
        skew_cycles: Option<&BTreeMap<String, i64>>,
    ) -> f64 {
        let skew = skew_cycles
            .and_then(|skew| skew.get(clock.name))
            .copied()
            .unwrap_or(0);
        let extra = i64::from(self.reference_clock_ghz.is_none());
        (i128::from(skew) + i128::from(extra)) as f64 / clock.clock_ghz
    }
}

fn required_clock(value: &Value) -> Result<f64, ClockPlanError> {
    value
        .as_f64()
        .filter(|clock| clock.is_finite() && *clock > 0.0)
        .ok_or(ClockPlanError(
            "a controller clock must be finite and positive",
        ))
}

fn controller_clock(
    row: &Value,
    program: f64,
    multi: bool,
) -> Result<ControllerClock<'_>, ClockPlanError> {
    let ratio = <[u64; 2]>::deserialize(&row["clock_ratio"])
        .map_err(|_| ClockPlanError("a controller clock needs a ratio of two positive integers"))?;
    let [numerator, denominator] = ratio;
    if numerator == 0 || denominator == 0 {
        return Err(ClockPlanError(
            "a controller clock needs a ratio of two positive integers",
        ));
    }
    let factor = gcd(numerator, denominator);
    let calculated = program * (numerator as f64 / denominator as f64);
    let own = &row["limits"]["clock_ghz"];
    let clock_ghz = if own.is_null() {
        calculated
    } else {
        required_clock(own)?
    };
    if !calculated.is_finite()
        || calculated <= 0.0
        || (calculated - clock_ghz).abs() > 1e-9 * clock_ghz
    {
        return Err(ClockPlanError(
            "the controller clock differs from its program-clock ratio",
        ));
    }
    let name = if multi {
        row["name"]
            .as_str()
            .ok_or(ClockPlanError("a controller clock needs a name"))?
    } else {
        "controller"
    };
    let grid_cycles =
        row["grid_cycles"]
            .as_u64()
            .filter(|grid| *grid > 0)
            .ok_or(ClockPlanError(
                "a controller clock needs a positive cycle grid",
            ))?;
    Ok(ControllerClock {
        name,
        clock_ghz,
        ratio: [numerator / factor, denominator / factor],
        grid_cycles,
    })
}

#[derive(Deserialize)]
struct Owner {
    role: LineRole,
    qudit: i64,
    controller: usize,
}

fn read_owners(
    control: &Value,
    count: usize,
) -> Result<BTreeMap<(LineRole, i64), usize>, ClockPlanError> {
    let mut owners = BTreeMap::new();
    let rows = Vec::<Owner>::deserialize(&control["line_owners"])
        .map_err(|_| ClockPlanError("invalid controller line ownership"))?;
    for Owner {
        role,
        qudit,
        controller,
    } in rows
    {
        if qudit < 0
            || controller >= count
            || owners
                .insert((role, qudit), controller)
                .is_some_and(|previous| previous != controller)
        {
            return Err(ClockPlanError("invalid controller line ownership"));
        }
    }
    Ok(owners)
}

fn gcd(mut first: u64, mut second: u64) -> u64 {
    while second != 0 {
        (first, second) = (second, first % second);
    }
    first
}
