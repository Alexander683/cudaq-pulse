// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::{BTreeMap, HashSet};

use serde_json::{Value, json};

use super::{
    ConstantRate, DriftError, DriftParameter, LogWalk, OrnsteinUhlenbeck, RandomWalk,
    ReadoutParameter, Telegraph, read_age,
};
use crate::{
    Target, Time,
    system::{
        Coupling, Frequency, PhysicalQudit, Problem, ProblemKind, QuantumSystem, SystemError,
    },
};

/// A drift law to bind to one calibrated parameter.
#[derive(Clone, Debug)]
#[non_exhaustive]
pub enum DriftLaw {
    /// Mean-reverting noise about the calibrated value.
    OrnsteinUhlenbeck {
        /// Long-time standard deviation in the parameter's own units.
        sigma: f64,
        /// Time scale of mean reversion.
        correlation_time: Time,
    },
    /// Switches between the calibrated value and a fraction of it.
    Telegraph {
        /// Fraction of the calibrated value in the low state.
        low_fraction: f64,
        /// Mean residence time in either state.
        dwell: Time,
    },
    /// Brownian motion added to the calibrated value.
    RandomWalk {
        /// Standard deviation reached after `per` time.
        sigma: f64,
        /// Time over which `sigma` is measured.
        per: Time,
    },
    /// Brownian motion of the parameter's logarithm.
    LogWalk {
        /// Logarithmic standard deviation reached after `per` time.
        sigma: f64,
        /// Time over which `sigma` is measured.
        per: Time,
    },
    /// A fixed offset rate chosen once from a Gaussian distribution.
    ConstantRate {
        /// Standard deviation of the offset at `per` time.
        sigma: f64,
        /// Time over which `sigma` is measured.
        per: Time,
    },
}

type Sample = dyn Fn(f64, &Time) -> Result<f64, DriftError> + Send + Sync;

impl DriftLaw {
    fn bind(&self, seed: u128, parameter: DriftParameter) -> Result<Box<Sample>, DriftError> {
        match self {
            Self::OrnsteinUhlenbeck {
                sigma,
                correlation_time,
            } => {
                let law = OrnsteinUhlenbeck::seeded_for(
                    seed,
                    parameter,
                    *sigma,
                    correlation_time.clone(),
                )?;
                Ok(Box::new(move |base, age| law.at(base, age)))
            }
            Self::Telegraph {
                low_fraction,
                dwell,
            } => {
                let law = Telegraph::seeded_for(seed, parameter, *low_fraction, dwell.clone())?;
                Ok(Box::new(move |base, age| law.at(base, age)))
            }
            Self::RandomWalk { sigma, per } => {
                let law = RandomWalk::seeded(seed, parameter, *sigma, per.clone())?;
                Ok(Box::new(move |base, age| law.at(base, age)))
            }
            Self::LogWalk { sigma, per } => {
                let law = LogWalk::seeded(seed, parameter, *sigma, per.clone())?;
                Ok(Box::new(move |base, age| law.at(base, age)))
            }
            Self::ConstantRate { sigma, per } => {
                let law = ConstantRate::seeded(seed, parameter, *sigma, per.clone())?;
                Ok(Box::new(move |base, age| law.at(base, age)))
            }
        }
    }
}

struct BoundLaw {
    parameter: DriftParameter,
    law: DriftLaw,
    sample: Box<Sample>,
}

/// Independent, reproducible drift histories for selected system parameters.
pub struct Drift {
    seed: u128,
    entries: Vec<BoundLaw>,
}

impl Drift {
    /// Bind the laws to `seed` using each parameter's independent Python-compatible history.
    ///
    /// Each parameter can have one law. A coupling pair is unique in either order.
    pub fn new(
        laws: impl IntoIterator<Item = (DriftParameter, DriftLaw)>,
        seed: u128,
    ) -> Result<Self, DriftError> {
        let mut seen = HashSet::new();
        let mut entries = Vec::new();
        for (parameter, law) in laws {
            let unique = match parameter {
                DriftParameter::CouplingStrength(mut pair) => {
                    pair.sort_unstable();
                    DriftParameter::CouplingStrength(pair)
                }
                _ => parameter,
            };
            if !seen.insert(unique) {
                return Err(DriftError("each parameter can have only one drift law"));
            }
            let sample = law.bind(seed, parameter)?;
            entries.push(BoundLaw {
                parameter,
                law,
                sample,
            });
        }
        Ok(Self { seed, entries })
    }

    /// Seed used by this collection of histories.
    #[doc = include_str!("../../python_links/system/drift/Drift/seed.md")]
    pub fn seed(&self) -> u128 {
        self.seed
    }

    /// The supplied laws in registration order.
    #[doc = include_str!("../../python_links/system/drift/Drift/laws.md")]
    pub fn laws(&self) -> impl Iterator<Item = (DriftParameter, &DriftLaw)> {
        self.entries
            .iter()
            .map(|entry| (entry.parameter, &entry.law))
    }

    /// Evaluate the true system parameters at `age`, retaining its calibrated target.
    pub fn at<'a>(
        &self,
        system: &'a QuantumSystem,
        age: &Time,
    ) -> Result<DriftedSystem<'a>, SystemError> {
        if system.model().kind.is_none() {
            return Err(problem(
                "model",
                ProblemKind::Unsupported,
                "drift needs a simulation model",
            ));
        }
        read_age(0.0, age).map_err(|error| problem("age", ProblemKind::Invalid, error.0))?;
        let mut qudits = BTreeMap::new();
        let mut couplings = system.couplings.clone();
        for rule in &self.entries {
            let carrier = match rule.parameter {
                DriftParameter::CouplingStrength([a, b]) => {
                    let path = format!("couplings[{a},{b}].strength_hz");
                    let coupling = couplings
                        .iter_mut()
                        .find(|coupling| coupling.qudits == [a, b] || coupling.qudits == [b, a])
                        .ok_or_else(|| {
                            problem(&path, ProblemKind::Invalid, "coupling is not in the system")
                        })?;
                    let value = coupling.strength_hz.ok_or_else(|| {
                        problem(
                            &path,
                            ProblemKind::Invalid,
                            "calibrated strength is not stated",
                        )
                    })?;
                    let moved = if coupling.qudits == [a, b] {
                        sample(rule.sample.as_ref(), value, age)
                    } else {
                        rule.law
                            .bind(self.seed, DriftParameter::CouplingStrength(coupling.qudits))
                            .and_then(|sampler| sample(sampler.as_ref(), value, age))
                    };
                    coupling.strength_hz =
                        Some(moved.map_err(|error| problem(&path, ProblemKind::Invalid, error.0))?);
                    continue;
                }
                DriftParameter::Qudit(carrier, _)
                | DriftParameter::DriveAmplitudeScale(carrier)
                | DriftParameter::Readout(carrier, _)
                | DriftParameter::AmplifierGain(carrier, _)
                | DriftParameter::AmplifierNoiseTemperature(carrier, _) => carrier,
            };
            let path = format!("qudits[{carrier}]");
            let calibrated = system.qudit(carrier).ok_or_else(|| {
                problem(&path, ProblemKind::Invalid, "carrier is not in the system")
            })?;
            if !matches!(calibrated.frequency, Frequency::Absolute(_)) {
                return Err(problem(
                    &path,
                    ProblemKind::Unsupported,
                    "drift needs an absolute carrier frequency",
                ));
            }
            let current = qudits
                .entry(carrier)
                .or_insert_with(|| calibrated.as_value());
            move_qudit(current, calibrated, age, rule).map_err(|error| {
                problem(
                    &format!("{path}.{}", field_path(rule.parameter)),
                    ProblemKind::Invalid,
                    error.0,
                )
            })?;
        }

        let mut true_qudits = system.qudits().clone();
        for (carrier, value) in qudits {
            let parsed = super::super::reader::read_drifted_qudit(&value, carrier)?;
            true_qudits.insert(carrier, parsed);
        }
        Ok(DriftedSystem {
            calibrated: system,
            qudits: true_qudits,
            couplings,
        })
    }
}

/// Calibrated system and the true qudit and coupling values at a drift age.
pub struct DriftedSystem<'a> {
    calibrated: &'a QuantumSystem,
    qudits: BTreeMap<i64, PhysicalQudit>,
    couplings: Vec<Coupling>,
}

impl<'a> DriftedSystem<'a> {
    /// System whose recording inputs and compiled frequencies are retained.
    pub fn calibrated(&self) -> &'a QuantumSystem {
        self.calibrated
    }

    /// Compile against the calibrated system, including its controller settings.
    pub fn target(&self) -> Result<Target, SystemError> {
        self.calibrated.target()
    }

    /// True parameters indexed by physical carrier.
    #[doc = include_str!("../../python_links/system/drift/DriftedSystem/true_qudits.md")]
    pub fn true_qudits(&self) -> &BTreeMap<i64, PhysicalQudit> {
        &self.qudits
    }

    /// True couplings in calibrated system order.
    #[doc = include_str!("../../python_links/system/drift/DriftedSystem/true_couplings.md")]
    pub fn true_couplings(&self) -> &[Coupling] {
        &self.couplings
    }
}

fn problem(path: &str, kind: ProblemKind, message: &str) -> SystemError {
    SystemError::Definition(vec![Problem {
        path: path.into(),
        kind,
        message: message.into(),
        fix: None,
    }])
}

fn field_path(parameter: DriftParameter) -> String {
    match parameter {
        DriftParameter::Qudit(_, field) => field.field().into(),
        DriftParameter::DriveAmplitudeScale(_) => "drive.amplitude_scale_rad_per_ns".into(),
        DriftParameter::Readout(_, field) => format!("readout.{}", field.field()),
        DriftParameter::AmplifierGain(_, stage) => format!("readout.amplifiers[{stage}].gain_db"),
        DriftParameter::AmplifierNoiseTemperature(_, stage) => {
            format!("readout.amplifiers[{stage}].noise_temperature_k")
        }
        DriftParameter::CouplingStrength(_) => "strength_hz".into(),
    }
}

fn sample(sampler: &Sample, calibrated: f64, age: &Time) -> Result<f64, DriftError> {
    let value = sampler(calibrated, age)?;
    if !value.is_finite() {
        return Err(DriftError("the drift law must produce a finite value"));
    }
    Ok(value)
}

fn move_field(
    target: &mut Value,
    field: &str,
    default: Option<f64>,
    age: &Time,
    rule: &BoundLaw,
) -> Result<(), DriftError> {
    let stated = &target[field];
    let calibrated = if stated.is_null() {
        default
    } else {
        stated.as_f64()
    }
    .ok_or(DriftError(
        "the calibrated parameter must be a stated number",
    ))?;
    let moved = sample(rule.sample.as_ref(), calibrated, age)?;
    if !stated.is_null() || moved != calibrated {
        target[field] = json!(moved);
    }
    Ok(())
}

fn move_qudit(
    current: &mut Value,
    calibrated: &PhysicalQudit,
    age: &Time,
    rule: &BoundLaw,
) -> Result<(), DriftError> {
    match rule.parameter {
        DriftParameter::Qudit(_, field) => move_field(current, field.field(), None, age, rule),
        DriftParameter::DriveAmplitudeScale(_) => {
            let implicit_microwave;
            let source = if calibrated.drive.is_some() {
                calibrated
            } else {
                implicit_microwave = PhysicalQudit {
                    drive: Some(crate::system::Drive {
                        microwave: true,
                        amplitude_scale_rad_per_ns: None,
                    }),
                    ..calibrated.clone()
                };
                &implicit_microwave
            };
            let default = super::super::target::linear_drive_scale(source)
                .map_err(|_| DriftError("could not read the calibrated drive amplitude scale"))?;
            let mut drive = current["drive"].clone();
            move_field(&mut drive, "amplitude_scale_rad_per_ns", default, age, rule)?;
            if !drive.is_null() && current["drive"].is_null() {
                drive["kind"] = json!("microwave");
            }
            current["drive"] = drive;
            Ok(())
        }
        DriftParameter::Readout(_, field) => {
            if calibrated.readout.is_none() {
                return Err(DriftError("a dispersive readout is not stated"));
            }
            let target = &mut current["readout"];
            let default = match field {
                ReadoutParameter::Efficiency if target["efficiency"].is_null() => {
                    if target["amplifiers"]
                        .as_array()
                        .is_some_and(|stages| !stages.is_empty())
                    {
                        return Err(DriftError(
                            "drift amplifier gains or loss when the readout chain sets efficiency",
                        ));
                    }
                    Some(0.5)
                }
                ReadoutParameter::PhotonsAtUnitAmplitude
                    if target["photons_at_unit_amplitude"].is_null() =>
                {
                    let amplitude = calibrated
                        .gate("readout", [0, 1])
                        .and_then(|pulse| pulse.fields().get("amplitude"))
                        .and_then(Value::as_f64)
                        .filter(|amplitude| *amplitude != 0.0)
                        .unwrap_or(1.0);
                    Some(4.0 / amplitude.powi(2))
                }
                _ => None,
            };
            move_field(target, field.field(), default, age, rule)
        }
        DriftParameter::AmplifierGain(_, stage)
        | DriftParameter::AmplifierNoiseTemperature(_, stage) => {
            let target = current["readout"]["amplifiers"]
                .get_mut(stage)
                .ok_or(DriftError("amplifier stage is not in the readout chain"))?;
            let field = if matches!(rule.parameter, DriftParameter::AmplifierGain(..)) {
                "gain_db"
            } else {
                "noise_temperature_k"
            };
            move_field(target, field, None, age, rule)
        }
        DriftParameter::CouplingStrength(_) => unreachable!("a coupling does not change a qudit"),
    }
}
