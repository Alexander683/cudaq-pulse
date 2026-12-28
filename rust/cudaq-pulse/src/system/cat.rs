// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{collections::BTreeMap, fmt};

use serde_json::{Value, json};

use crate::{
    Error,
    formatting::PythonFloat,
    simulation::{Complex64, TwoPhotonCoupling, coherent_code_vectors, fock_code_vectors},
};

use super::{Problem, ProblemKind, QuantumSystem, SystemError};

/// Whether the lossy buffer is modeled as a qudit or eliminated.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CatBuffer {
    /// Keep the buffer as an explicit oscillator in the simulation.
    Modeled,
    /// Use effective storage dissipation after eliminating the buffer.
    Eliminated,
}

/// Parameters of a cat model with two-photon storage–buffer exchange.
#[doc = include_str!("../python_links/system/CatModel.md")]
#[derive(Clone, Debug, PartialEq)]
pub struct CatModel {
    pub(super) cats: BTreeMap<i64, i64>,
    pub(super) photons: BTreeMap<i64, f64>,
    pub(super) levels: BTreeMap<i64, usize>,
    pub(super) dense_up_to: usize,
    pub(super) buffer: CatBuffer,
}

#[derive(Clone, Debug)]
pub(crate) struct CatSimulation {
    pub(crate) model: CatModel,
    pub(crate) pairs: Vec<CatSimulationPair>,
}

#[derive(Clone, Debug)]
pub(crate) struct CatSimulationPair {
    pub(crate) storage: i64,
    pub(crate) buffer: i64,
    pub(crate) strength_hz: Option<f64>,
    pub(crate) control: Option<super::tuning::CouplingControl>,
}

impl CatSimulation {
    pub(crate) fn new(system: &QuantumSystem, model: &CatModel) -> Self {
        let pairs = model
            .cats()
            .iter()
            .map(|(&storage, &buffer)| CatSimulationPair {
                storage,
                buffer,
                strength_hz: system
                    .coupling(storage, buffer)
                    .and_then(|pair| pair.strength_hz),
                control: system.coupling_control(storage, buffer).cloned(),
            })
            .collect();
        Self {
            model: model.clone(),
            pairs,
        }
    }
}

impl CatModel {
    /// Storage carrier IDs mapped to their buffer carrier IDs.
    #[doc = include_str!("../python_links/system/CatModel/cats.md")]
    pub fn cats(&self) -> &BTreeMap<i64, i64> {
        &self.cats
    }

    /// Photon count in each storage's code states.
    #[doc = include_str!("../python_links/system/CatModel/photons.md")]
    pub fn photons(&self) -> &BTreeMap<i64, f64> {
        &self.photons
    }

    /// Amplitude of the coherent code states for the given storage.
    #[doc = include_str!("../python_links/system/CatModel/alpha.md")]
    pub fn alpha(&self, storage: i64) -> Option<f64> {
        self.photons.get(&storage).map(|photons| photons.sqrt())
    }

    /// Return the two truncated coherent code vectors for a storage carrier.
    /// Other carriers use the first two Fock levels.
    ///
    /// # Errors
    ///
    /// Returns an error for a buffer, whose code is defined by its storage.
    #[doc = include_str!("../python_links/system/CatModel/code_states.md")]
    pub fn code_states(&self, qudit: i64, levels: usize) -> Result<[Vec<Complex64>; 2], Error> {
        if let Some(&photons) = self.photons.get(&qudit) {
            return Ok(coherent_code_vectors(levels, photons));
        }
        if let Some((&storage, _)) = self.cats.iter().find(|&(_, &buffer)| buffer == qudit) {
            return Err(Error::InvalidSimulationInput(format!(
                "qudit {qudit} is a buffer; the qubit of its cat is in the storage {storage}"
            )));
        }
        Ok(fock_code_vectors(levels))
    }

    /// Largest register dimension simulated by a density matrix.
    #[doc = include_str!("../python_links/system/CatModel/dense_up_to.md")]
    pub fn dense_up_to(&self) -> usize {
        self.dense_up_to
    }

    #[doc = include_str!("../python_links/system/CatModel/buffer.md")]
    pub fn buffer(&self) -> CatBuffer {
        self.buffer
    }

    fn uniform_photons(&self) -> Option<f64> {
        self.photons
            .values()
            .next()
            .copied()
            .filter(|first| self.photons.values().all(|value| value == first))
    }

    pub(super) fn as_value(&self) -> Value {
        let photons = self.uniform_photons();
        json!({
            "kind": "cat",
            "cats": self.cats,
            "photons": photons.map_or_else(|| json!(self.photons), |value| json!(value)),
            "dense_up_to": self.dense_up_to,
            "buffer": match self.buffer {
                CatBuffer::Modeled => "modeled",
                CatBuffer::Eliminated => "eliminated",
            },
        })
    }
}

impl fmt::Display for CatModel {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "CatModel(cats={:?}, photons=", self.cats)?;
        if let Some(photons) = self.uniform_photons() {
            write!(f, "{}", PythonFloat(photons))?;
        } else {
            f.write_str("mappingproxy({")?;
            for (index, (storage, &photons)) in self.photons.iter().enumerate() {
                if index != 0 {
                    f.write_str(", ")?;
                }
                write!(f, "{storage}: {}", PythonFloat(photons))?;
            }
            f.write_str("})")?;
        }
        if !self.levels.is_empty() {
            write!(f, ", levels={:?}", self.levels)?;
        }
        write!(f, ", dense_up_to={}", self.dense_up_to)?;
        if self.buffer == CatBuffer::Eliminated {
            f.write_str(", buffer='eliminated'")?;
        }
        f.write_str(")")
    }
}

impl QuantumSystem {
    /// Read the static two-photon couplings for CPU simulation.
    /// External pump controls are supplied separately in the simulation options.
    pub fn static_cat_exchange(&self) -> Result<Vec<TwoPhotonCoupling>, SystemError> {
        let Some(cat) = self.model().cat() else {
            return Ok(Vec::new());
        };
        cat.cats()
            .iter()
            .map(|(&storage, &buffer)| {
                let strength_hz = self
                    .coupling(storage, buffer)
                    .and_then(|coupling| coupling.strength_hz)
                    .ok_or_else(|| {
                        SystemError::Definition(vec![Problem {
                            path: "couplings".into(),
                            kind: ProblemKind::Invalid,
                            message: format!(
                                "qudits {storage} and {buffer} have no measured exchange strength"
                            ),
                            value: None,
                            fix: None,
                        }])
                    })?;
                Ok(TwoPhotonCoupling {
                    storage,
                    buffer,
                    strength_hz,
                    pump_hz_per_amplitude: 0.0,
                })
            })
            .collect()
    }
}
