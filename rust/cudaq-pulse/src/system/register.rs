// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::fmt;

use super::{Register, SystemError};
use crate::{
    Argument, BuildError, BuildResult, CompileError, CompileOptions, CompiledKernel, Kernel,
    Scheduled, Target, compile,
};

/// A failure while compiling a kernel for a logical register.
#[derive(Debug)]
#[non_exhaustive]
pub enum RegisterCompileError {
    /// The register's quantum system could not supply a target.
    Target(SystemError),
    /// The bare kernel failed while recording operations.
    Record(BuildError),
    /// The recording used a target other than the one supplied to the callback.
    TargetMismatch,
    /// The kernel could not be compiled with this register's placement.
    Compile(CompileError),
}

impl fmt::Display for RegisterCompileError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Target(error) => {
                write!(f, "could not derive the register's compile target: {error}")
            }
            Self::Record(error) => {
                write!(f, "could not record the kernel for the register: {error}")
            }
            Self::TargetMismatch => {
                f.write_str("the kernel was recorded against a different target")
            }
            Self::Compile(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for RegisterCompileError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Target(error) => Some(error),
            Self::Record(error) => Some(error),
            Self::TargetMismatch => None,
            Self::Compile(error) => Some(error),
        }
    }
}

/// A compiled kernel with the physical placement selected by a logical register.
#[derive(Debug)]
pub struct RegisterKernel {
    compiled: CompiledKernel,
    carriers: Box<[i64]>,
}

impl RegisterKernel {
    /// Access diagnostics, numeric parameters, and explicit placement APIs.
    pub fn compiled(&self) -> &CompiledKernel {
        &self.compiled
    }

    /// Bind numeric arguments and schedule the kernel with the saved placement.
    pub fn lower(&self, arguments: &[Argument]) -> Result<Scheduled, CompileError> {
        self.compiled.lower_placed(arguments, &self.carriers)
    }
}

impl Register<'_> {
    /// Record and compile a bare kernel using this register's quantum system.
    ///
    /// The callback receives the inferred target. A kernel that allocates
    /// runtime qudit slots must allocate one per register entry. Its slots bind
    /// to physical carriers in register order when [RegisterKernel::lower]
    /// is called. A kernel with fixed carriers uses the inferred target and
    /// keeps the carriers it recorded.
    ///
    /// ```no_run
    /// # #[cfg(feature = "macros")]
    /// # fn run() -> Result<(), Box<dyn std::error::Error>> {
    /// use cudaq_pulse::{BuildResult, CompileOptions, kernel, system::QuantumSystem};
    ///
    /// #[kernel]
    /// fn first_pulse() -> BuildResult<()> {
    ///     let qubit = runtime_qudit(0)?;
    ///     let mut output = drive_line(&qubit)?;
    ///     drive(&mut output, square(40, 0.2)?)
    /// }
    ///
    /// let system = QuantumSystem::from_spec("transmon_surface17")?;
    /// let register = system.register(&[2]).unwrap();
    /// let compiled = register.compile(first_pulse, &CompileOptions::default())?;
    /// let scheduled = compiled.lower(&[])?;
    /// # let _ = scheduled;
    /// # Ok(())
    /// # }
    /// ```
    pub fn compile(
        &self,
        record: impl for<'target> FnOnce(&'target Target) -> BuildResult<Kernel<'target>>,
        options: &CompileOptions<'_>,
    ) -> Result<RegisterKernel, RegisterCompileError> {
        let target = self.system.target().map_err(RegisterCompileError::Target)?;
        let kernel = record(&target).map_err(RegisterCompileError::Record)?;
        if !std::ptr::eq(kernel.target, &target) {
            return Err(RegisterCompileError::TargetMismatch);
        }

        let slots = kernel.slot_count as usize;
        let carriers: &[i64] = if slots == 0 { &[] } else { self.carriers() };
        if slots != carriers.len() {
            return Err(RegisterCompileError::Compile(CompileError::CarrierCount {
                expected: slots,
                found: carriers.len(),
            }));
        }
        let compiled = compile(&kernel, options).map_err(RegisterCompileError::Compile)?;
        Ok(RegisterKernel {
            compiled,
            carriers: carriers.into(),
        })
    }
}
