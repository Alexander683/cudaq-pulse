// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use super::{CpuProgramOptions, SimOptions, ensemble::invalid};
use crate::{
    Error, LineRole, Scheduled, Target,
    system::{Coupling, ResidualZZ},
    target::SimulationInteractions,
};

pub(super) fn with_simulation_options<T>(
    program: &Scheduled,
    options: &SimOptions<'_>,
    run: impl FnOnce(&SimOptions<'_>) -> Result<T, Error>,
) -> Result<T, Error> {
    let infer_modes = options.program.modes.is_empty();
    if !infer_modes && !options.program.level_counts.is_empty() {
        return run(options);
    }
    let scheduled_carriers;
    let modes = if infer_modes {
        scheduled_carriers = program.simulation_carriers()?;
        scheduled_carriers.as_slice()
    } else {
        options.program.modes
    };

    let explicit = &options.program;
    let target = program.target();
    let carrier_slots = target.qudit_frequencies_hz().len();
    let infer_thermal = infer_modes && explicit.thermal_populations.is_empty();
    let model = target.simulation_interactions().filter(|_| infer_modes);
    let infer_t1 = model.is_some() && explicit.t1_ns.is_empty();
    let infer_t2 = model.is_some() && explicit.t2_ns.is_empty();
    let mut levels = vec![0; carrier_slots];
    let mut thermal = if infer_thermal {
        vec![0.0; carrier_slots]
    } else {
        Vec::new()
    };
    let mut t1 = infer_t1.then(|| vec![0.0; carrier_slots]);
    let mut t2 = infer_t2.then(|| vec![0.0; carrier_slots]);
    for &carrier in modes {
        let defaults = target.simulation_defaults(carrier).ok_or_else(|| {
            invalid(format!(
                "physical carrier {carrier} has no simulation model"
            ))
        })?;
        let slot = carrier as usize;
        levels[slot] = match explicit.level_counts.get(slot) {
            Some(&count) if count != 0 => count,
            _ => i64::try_from(defaults.levels)
                .map_err(|_| invalid("the simulation level count exceeds the supported range"))?,
        };
        if infer_thermal {
            thermal[slot] = defaults.thermal_population;
        }
        if let Some(t1) = &mut t1 {
            t1[slot] = scalar_decay(defaults.t1_ns, "T1", carrier, explicit)?;
        }
        if let Some(t2) = &mut t2 {
            t2[slot] = scalar_decay(defaults.t2_ns, "Ramsey T2*", carrier, explicit)?;
        }
    }
    let interactions = if let Some(model) = model {
        InferredInteractions::new(target, model, modes, &levels, explicit)?
    } else {
        InferredInteractions::default()
    };
    run(&SimOptions {
        program: CpuProgramOptions {
            modes,
            level_counts: &levels,
            thermal_populations: if infer_thermal {
                &thermal
            } else {
                explicit.thermal_populations
            },
            t1_ns: t1.as_deref().unwrap_or(explicit.t1_ns),
            t2_ns: t2.as_deref().unwrap_or(explicit.t2_ns),
            couplings: inferred_or(&interactions.exchange, explicit.couplings),
            residual_zz: inferred_or(&interactions.residual_zz, explicit.residual_zz),
            qudit_frequency_hz: inferred_or(&interactions.frequencies, explicit.qudit_frequency_hz),
            anharmonicity_hz: inferred_or(&interactions.anharmonicity, explicit.anharmonicity_hz),
            ..*explicit
        },
        ..*options
    })
}

fn inferred_or<'a, T>(inferred: &'a [T], explicit: &'a [T]) -> &'a [T] {
    if inferred.is_empty() {
        explicit
    } else {
        inferred
    }
}

fn scalar_decay(
    time: Option<f64>,
    name: &str,
    carrier: i64,
    explicit: &CpuProgramOptions<'_>,
) -> Result<f64, Error> {
    if let Some(time) = time {
        return Ok(time);
    }
    if explicit
        .collapse_operators
        .iter()
        .any(|operator| operator.carrier == carrier)
    {
        return Ok(0.0);
    }
    Err(invalid(format!(
        "physical carrier {carrier} has transition-resolved {name}; provide explicit decay times or collapse operators"
    )))
}

#[derive(Default)]
struct InferredInteractions {
    exchange: Vec<Coupling>,
    residual_zz: Vec<ResidualZZ>,
    frequencies: Vec<f64>,
    anharmonicity: Vec<f64>,
}

impl InferredInteractions {
    fn new(
        target: &Target,
        model: &SimulationInteractions,
        modes: &[i64],
        levels: &[i64],
        explicit: &CpuProgramOptions<'_>,
    ) -> Result<Self, Error> {
        let active = |id| modes.binary_search(&id).is_ok();
        let ends_active = |pair: [i64; 2]| pair.iter().all(|&id| active(id));
        let mut inferred = Self::default();
        if explicit.residual_zz.is_empty() {
            inferred.residual_zz.extend(
                model
                    .residual_zz
                    .iter()
                    .filter(|term| ends_active(term.qudits))
                    .cloned(),
            );
        }
        if !explicit.couplings.is_empty() || model.exchange.is_empty() {
            return Ok(inferred);
        }
        for coupling in model
            .exchange
            .iter()
            .filter(|pair| ends_active(pair.qudits))
        {
            if coupling.strength_hz.is_none() {
                return Err(invalid(format!(
                    "simulating needs the measured exchange strength of carriers {:?}",
                    coupling.qudits
                )));
            }
            inferred.exchange.push(coupling.clone());
        }
        let infer_frequencies = explicit.qudit_frequency_hz.is_empty();
        let infer_anharmonicity =
            explicit.anharmonicity_hz.is_empty() && modes.iter().any(|&id| levels[id as usize] > 2);
        if infer_frequencies {
            inferred.frequencies.resize(levels.len(), 0.0);
        }
        if infer_anharmonicity {
            inferred.anharmonicity.resize(levels.len(), 0.0);
        }
        for &carrier in modes {
            let dropped_exchange = model.dressed_frames
                && model.exchange.iter().any(|pair| {
                    pair.strength_hz.is_some_and(|strength| strength != 0.0)
                        && pair.qudits.contains(&carrier)
                        && !ends_active(pair.qudits)
                });
            let kept_exchange = inferred.exchange.iter().any(|pair| {
                pair.strength_hz.is_some_and(|strength| strength != 0.0)
                    && pair.qudits.contains(&carrier)
            });
            let slot = carrier as usize;
            if dropped_exchange
                && kept_exchange
                && (infer_frequencies || infer_anharmonicity && levels[slot] > 2)
            {
                return Err(invalid(format!(
                    "physical carrier {carrier} has both retained and omitted exchange neighbours in a dressed frame; provide explicit simulation frequencies and anharmonicities"
                )));
            }
            let defaults = target
                .simulation_defaults(carrier)
                .expect("simulation modes were validated against the target");
            if infer_frequencies {
                inferred.frequencies[slot] = if dropped_exchange {
                    target.qudit_frequencies_hz()[slot]
                } else {
                    defaults.bare_frequency_hz
                };
            }
            if infer_anharmonicity {
                inferred.anharmonicity[slot] = if dropped_exchange && levels[slot] > 2 {
                    target
                        .line_tones(carrier, LineRole::Drive)
                        .and_then(|tones| {
                            let tones = &tones.frequencies_hz;
                            Some(tones.get(&[1, 2])? - tones.get(&[0, 1])?)
                        })
                        .ok_or_else(|| invalid(format!(
                            "physical carrier {carrier} needs dressed 0–1 and 1–2 tones to infer its anharmonicity"
                        )))?
                } else {
                    defaults.anharmonicity_hz
                };
            }
        }
        Ok(inferred)
    }
}
