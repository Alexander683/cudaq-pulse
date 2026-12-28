// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::time::Duration;

use crate::{CompiledKernel, Scheduled};

/// Elapsed time of the stages executed during Rust kernel compilation.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct CompileTimings {
    pub(super) trace: Duration,
    pub(super) ffi: Duration,
    pub(super) passes: Duration,
    pub(super) schedule: Duration,
}

impl CompileTimings {
    /// Milliseconds spent recording the Rust kernel's packed operations.
    pub fn trace_ms(&self) -> f64 {
        self.trace.as_secs_f64() * 1_000.0
    }

    /// Milliseconds spent building the native module and configuring its target.
    pub fn ffi_ms(&self) -> f64 {
        self.ffi.as_secs_f64() * 1_000.0
    }

    /// Milliseconds spent preparing the compiler passes and running the passes
    /// that can execute before binding arguments.
    pub fn passes_ms(&self) -> f64 {
        self.passes.as_secs_f64() * 1_000.0
    }

    /// Milliseconds spent scheduling and checking the module during compilation.
    /// This is zero when argument binding defers scheduling to lowering.
    pub fn schedule_ms(&self) -> f64 {
        self.schedule.as_secs_f64() * 1_000.0
    }

    /// Sum of the four measured stages in milliseconds.
    pub fn total_ms(&self) -> f64 {
        (self.trace + self.ffi + self.passes + self.schedule).as_secs_f64() * 1_000.0
    }
}

impl CompiledKernel {
    /// Read the timing recorded during compilation. Lowering a call preserves
    /// these measurements.
    pub fn compile_timings(&self) -> &CompileTimings {
        &self.state.target.properties.timings
    }

    /// Name of the quantum system that produced the compile target. A raw target
    /// document without a system object has an empty name.
    pub fn quantum_system_name(&self) -> &str {
        self.state.target.target.system_name()
    }
}

impl Scheduled {
    /// Timing of the Rust compilation this schedule came from. An MLIR program
    /// read by the loader has zero times for these Rust compilation stages.
    pub fn compile_timings(&self) -> &CompileTimings {
        &self.target.properties.timings
    }

    /// Name of the quantum system used to compile or load this program.
    pub fn quantum_system_name(&self) -> &str {
        self.target().system_name()
    }
}
