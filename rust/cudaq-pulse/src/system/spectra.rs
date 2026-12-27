// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use super::{BareQudit, ModelKind, PhysicalQudit, Problem, ProblemKind, SystemError, SystemModel};
use crate::system::dressing::SpectrumError;

impl SystemModel {
    /// The default transition driven by a line's own tone.
    #[doc = include_str!("../python_links/system/SystemModel/DEFAULT_TRANSITION.md")]
    pub const DEFAULT_TRANSITION: [usize; 2] = [0, 1];

    /// Build a generic, oscillator, or transmon model with per-carrier level overrides.
    /// Cat and neutral-atom models carry additional parameters in their system definitions.
    pub fn new(kind: ModelKind, levels: BTreeMap<i64, usize>) -> Result<Self, SystemError> {
        if matches!(kind, ModelKind::Cat | ModelKind::NeutralAtom) {
            return Err(invalid_model(
                "model.kind",
                "supply this model and its parameters in the system definition".into(),
            ));
        }
        for (&qudit, &count) in &levels {
            if qudit < 0 {
                return Err(invalid_model(
                    "model.levels",
                    format!("levels keys are qudit indices (ints from 0), got {qudit}"),
                ));
            }
            if count < 2 {
                return Err(invalid_model(
                    "model.levels",
                    format!("qudit {qudit} needs 2 or more levels (an int), got {count}"),
                ));
            }
        }
        Ok(Self {
            kind: Some(kind),
            levels,
            neutral_atom: None,
            cat: None,
        })
    }

    /// Return the default level count before applying per-carrier overrides.
    #[doc = include_str!("../python_links/system/SystemModel/default_levels.md")]
    pub fn default_levels(&self) -> usize {
        self.kind.unwrap_or(ModelKind::Generic).default_levels()
    }

    /// Return the bare energies in hertz from the ground level.
    #[doc = include_str!("../python_links/system/SystemModel/energies_hz.md")]
    pub fn energies_hz(
        &self,
        qudit: &PhysicalQudit,
        levels: usize,
    ) -> Result<Vec<f64>, SystemError> {
        let kind = self.kind.unwrap_or(ModelKind::Generic);
        let bare = BareQudit {
            frequency: qudit.frequency,
            anharmonicity_hz: qudit.anharmonicity_hz,
            levels,
        };
        bare.energies(kind, levels).map_err(|error| {
            let index = qudit.index;
            let message = match error {
                SpectrumError::MissingAnharmonicity => format!(
                    "qudit {index} gives no anharmonicity_hz, which a transmon of \
                     {levels} levels needs: give PhysicalQudit(..., anharmonicity_hz=...), \
                     or simulate it with two levels (TransmonModel(levels={{{index}: 2}}))"
                ),
                _ => error.to_string(),
            };
            invalid_model("model", message)
        })
    }

    /// Return all upward transition frequencies in hertz, ordered by level pair.
    /// With a carrier per transition, the values are offsets from those carriers.
    #[doc = include_str!("../python_links/system/SystemModel/transitions_hz.md")]
    pub fn transitions_hz(
        &self,
        qudit: &PhysicalQudit,
        levels: usize,
    ) -> Result<BTreeMap<[usize; 2], f64>, SystemError> {
        let energies = self.energies_hz(qudit, levels)?;
        Ok(energies
            .iter()
            .enumerate()
            .flat_map(|(lower, &start)| {
                energies
                    .iter()
                    .enumerate()
                    .skip(lower + 1)
                    .map(move |(upper, &end)| ([lower, upper], end - start))
            })
            .collect())
    }

    /// Report whether each transition has its own carrier at this level count.
    pub fn per_transition_carrier(&self, qudit: &PhysicalQudit, levels: usize) -> bool {
        BareQudit {
            frequency: qudit.frequency,
            anharmonicity_hz: qudit.anharmonicity_hz,
            levels,
        }
        .per_transition(self.kind.unwrap_or(ModelKind::Generic))
    }
}

fn invalid_model(path: &str, message: String) -> SystemError {
    SystemError::Definition(vec![Problem {
        path: path.into(),
        kind: ProblemKind::Invalid,
        message,
        fix: None,
    }])
}
