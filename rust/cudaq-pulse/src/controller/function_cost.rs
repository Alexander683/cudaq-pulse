// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{collections::BTreeMap, fmt, mem};

use cudaq_pulse_sys as sys;

use super::{OpClass, OpCounts, OpCycles, usage::OVERFLOW};
use crate::{
    Error, check_abi,
    formatting::{PythonString, write_python_tuple},
    module::check_status,
};

/// Static resource summary supplied by the language that implements a classical function.
#[derive(Clone, Debug, Eq, PartialEq)]
#[doc = include_str!("../python_links/controller/FunctionCost.md")]
pub struct FunctionCost {
    /// Function identifier in the scheduled call manifest.
    #[doc = include_str!("../python_links/controller/FunctionCost/name.md")]
    pub name: String,
    /// Longest-path counts, including an addition and a branch per loop iteration.
    #[doc = include_str!("../python_links/controller/FunctionCost/ops.md")]
    pub ops: OpCounts,
    /// Operations stored when loops are rolled, including both arms of branches.
    #[doc = include_str!("../python_links/controller/FunctionCost/size.md")]
    pub size: u64,
    /// Maximum number of scalar locals held in addition to arguments and results.
    #[doc = include_str!("../python_links/controller/FunctionCost/local_count.md")]
    pub local_count: u64,
    /// Number of loops in the function body and its inlined helpers.
    #[doc = include_str!("../python_links/controller/FunctionCost/loop_count.md")]
    pub loop_count: u64,
    /// Functions whose helper bodies were included in the counts.
    #[doc = include_str!("../python_links/controller/FunctionCost/helpers.md")]
    pub helpers: Vec<String>,
    /// Source diagnostics that prevent static evaluation of the function.
    #[doc = include_str!("../python_links/controller/FunctionCost/violations.md")]
    pub violations: Vec<String>,
    /// Loop iterations on the longest path.
    #[doc = include_str!("../python_links/controller/FunctionCost/iteration_count.md")]
    pub iteration_count: u64,
    /// Operations stored when all loops are unrolled.
    #[doc = include_str!("../python_links/controller/FunctionCost/unrolled_size.md")]
    pub unrolled_size: u64,
    /// First use of each operation class, including classes used off the longest path.
    #[doc = include_str!("../python_links/controller/FunctionCost/uses.md")]
    pub uses: BTreeMap<OpClass, String>,
}

impl fmt::Display for FunctionCost {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "FunctionCost(name={}, ops={}, size={}, local_count={}, loop_count={}, helpers=",
            PythonString(&self.name),
            self.ops,
            self.size,
            self.local_count,
            self.loop_count,
        )?;
        write_python_tuple(f, self.helpers.iter().map(|helper| PythonString(helper)))?;
        f.write_str(", violations=")?;
        write_python_tuple(
            f,
            self.violations
                .iter()
                .map(|violation| PythonString(violation)),
        )?;
        write!(
            f,
            ", iteration_count={}, unrolled_size={}, _used={{",
            self.iteration_count, self.unrolled_size,
        )?;
        for (index, (class, place)) in self.uses.iter().enumerate() {
            if index > 0 {
                f.write_str(", ")?;
            }
            write!(f, "{}: {}", PythonString(class.name()), PythonString(place))?;
        }
        f.write_str("})")
    }
}

pub(super) struct EvaluatedCost {
    pub(super) operations: u64,
    pub(super) state_bytes: u128,
    pub(super) cycles: u128,
    pub(super) unrolled: bool,
}

impl FunctionCost {
    /// Total counted operations on the longest path.
    #[doc = include_str!("../python_links/controller/FunctionCost/total.md")]
    pub fn total(&self) -> u128 {
        self.ops.total()
    }

    /// Whether the function body satisfies the frontend's static cost rules.
    #[doc = include_str!("../python_links/controller/FunctionCost/runs_on_processor.md")]
    pub fn runs_on_processor(&self) -> bool {
        self.violations.is_empty()
    }

    /// Clock cycles on the longest path with the supplied processor costs.
    /// Rolled loops pay the processor's loop cost once per iteration.
    #[doc = include_str!("../python_links/controller/FunctionCost/processor_cycles.md")]
    pub fn processor_cycles(&self, cycles_per_op: &OpCycles, loops: bool) -> Result<u128, Error> {
        check_abi()?;
        Ok(self.evaluate(cycles_per_op, loops, 0, 0)?.cycles)
    }

    pub(super) fn evaluate(
        &self,
        cycles_per_op: &OpCycles,
        loops: bool,
        argument_bytes: u64,
        result_bytes: u64,
    ) -> Result<EvaluatedCost, Error> {
        let input = sys::cqp_classical_cost_input {
            size: mem::size_of::<sys::cqp_classical_cost_input>(),
            counts: std::array::from_fn(|index| {
                self.ops
                    .get(OpClass::ALL[index])
                    .expect("counted operation class")
            }),
            cycles: OpClass::ALL.map(|kind| cycles_per_op.get(kind)),
            iterations: self.iteration_count,
            stored_ops: self.size,
            unrolled_ops: self.unrolled_size,
            locals: self.local_count,
            argument_bytes,
            result_bytes,
            has_loops: u8::from(self.loop_count > 0),
            supports_loops: u8::from(loops),
        };
        let mut out = sys::cqp_classical_cost_metrics {
            size: mem::size_of::<sys::cqp_classical_cost_metrics>(),
            operations: 0,
            state_bytes_low: 0,
            state_bytes_high: 0,
            cycles_low: 0,
            cycles_high: 0,
            unrolled: 0,
        };
        // SAFETY: The ABI is checked by the caller. Both records live through
        // the call and specify their full sizes.
        let status = unsafe { sys::cqp_evaluate_classical_cost(&input, &mut out) };
        match status {
            sys::CQP_ERR_INVALID_VALUE => {
                return Err(Error::UnsupportedControllerReport(
                    "static function costs must include one add and branch for every loop iteration",
                ));
            }
            sys::CQP_ERR_UNSUPPORTED => return Err(OVERFLOW),
            _ => check_status(status)?,
        }
        let wide = |low, high| u128::from(low) | (u128::from(high) << 64);
        Ok(EvaluatedCost {
            operations: out.operations,
            state_bytes: wide(out.state_bytes_low, out.state_bytes_high),
            cycles: wide(out.cycles_low, out.cycles_high),
            unrolled: out.unrolled != 0,
        })
    }
}
