// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{fmt, sync::Arc};

use serde_json::Value;

use super::{
    CompileData, Coupling, Problem, ProblemKind, QuantumSystem, SystemError, derive_spectrum,
    tuning::CouplingControl,
};
use crate::{Error, simulation::Complex64};

/// The two lowering matrices supplied to a custom coupling operator.
pub struct CouplingOperatorInput<'a> {
    /// Truncations in the order of the carriers in the coupling.
    pub levels: [usize; 2],
    /// Joint lowering matrices A ⊗ I and I ⊗ B in row-major order.
    /// The second carrier varies fastest in the joint basis.
    pub lowering: [&'a [Complex64]; 2],
}

type Operator = dyn Fn(CouplingOperatorInput<'_>) -> Result<Vec<Complex64>, Error> + Send + Sync;

#[derive(Clone)]
pub(crate) struct CustomCouplingOperator {
    pub(crate) index: usize,
    pub(crate) qudits: [i64; 2],
    pub(crate) strength_hz: Option<f64>,
    pub(crate) control: Option<CouplingControl>,
    pub(crate) evaluate: Arc<Operator>,
}

impl fmt::Debug for CustomCouplingOperator {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CustomCouplingOperator")
            .field("qudits", &self.qudits)
            .field("strength_hz", &self.strength_hz)
            .finish_non_exhaustive()
    }
}

impl QuantumSystem {
    /// Copy an inline system with a custom operator on an existing pair.
    ///
    /// At each CPU simulation, the callback returns a row-major joint matrix
    /// O at the requested truncations. A coupling of strength g in hertz
    /// contributes 2πg(O + O†) in the carriers' rotating frames. Compilation
    /// uses the carrier tones with this pair's exchange omitted.
    /// A tabulated pair control modulates g on a baseband or pumped coupling line.
    pub fn with_coupling_operator(
        &self,
        mut qudits: [i64; 2],
        operator: impl Fn(CouplingOperatorInput<'_>) -> Result<Vec<Complex64>, Error>
        + Send
        + Sync
        + 'static,
    ) -> Result<Self, SystemError> {
        qudits.sort_unstable();
        let Some((index, coupling)) = self.couplings.iter().enumerate().find(|(_, coupling)| {
            let [a, b] = coupling.qudits;
            qudits == [a.min(b), a.max(b)]
        }) else {
            return Err(operator_problem(
                "couplings".into(),
                ProblemKind::Invalid,
                "a custom operator needs an existing coupling",
            ));
        };
        let path = format!("couplings[{index}].operator");
        if !matches!(self.compile_data, CompileData::Inline(_)) {
            return Err(operator_problem(
                path,
                ProblemKind::Unsupported,
                "custom coupling operators can be set on inline systems",
            ));
        }
        let [a, b] = qudits;
        if self.charge_coupling_hz(a, b).is_some() {
            return Err(operator_problem(
                path,
                ProblemKind::Invalid,
                "a coupling that states its own operator cannot give a charge coupling",
            ));
        }
        if self.model.cat().is_some() {
            return Err(operator_problem(
                path,
                ProblemKind::Unsupported,
                "custom operators currently support systems without a Cat model",
            ));
        }
        let mut system = self.clone();
        system.coupling_operators.insert(
            qudits,
            CustomCouplingOperator {
                index,
                qudits: coupling.qudits,
                strength_hz: coupling.strength_hz,
                control: self.coupling_control(a, b).cloned(),
                evaluate: Arc::new(operator),
            },
        );
        system.compile_data = CompileData::Inline(derive_spectrum(
            &system.model,
            &system.qudits,
            system.exchange_couplings(&system.couplings),
            system.dress,
        )?);
        Ok(system)
    }

    /// Return system-file data when all coupling operators can be represented there.
    pub fn try_as_dict(&self) -> Result<Value, SystemError> {
        if let Some(operator) = self.coupling_operators.values().next() {
            return Err(operator_problem(
                format!("couplings[{}].operator", operator.index),
                ProblemKind::Unsupported,
                "the custom operator is a callback, which a system file cannot hold",
            ));
        }
        Ok(self.as_dict())
    }

    pub(super) fn has_coupling_operator(&self, a: i64, b: i64) -> bool {
        self.coupling_operators.contains_key(&[a.min(b), a.max(b)])
    }

    pub(super) fn exchange_couplings<'a>(
        &'a self,
        couplings: &'a [Coupling],
    ) -> impl Iterator<Item = &'a Coupling> {
        couplings.iter().filter(|coupling| {
            let [a, b] = coupling.qudits;
            !self.has_coupling_operator(a, b)
        })
    }
}

fn operator_problem(path: String, kind: ProblemKind, message: &str) -> SystemError {
    SystemError::Definition(vec![Problem {
        path,
        kind,
        message: message.into(),
        value: None,
        fix: None,
    }])
}
