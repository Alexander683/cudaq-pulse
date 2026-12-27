// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

//! Common imports for recording, compiling, and simulating pulse kernels.
//!
//! With the default `macros` feature, the prelude also imports the
//! kernel attribute, which supplies bare pulse operations inside its body.
#![cfg_attr(
    feature = "macros",
    doc = r#"

A misspelled pulse operation is rejected at compile time.

```compile_fail,E0425
use cudaq_pulse::prelude::*;

#[kernel]
fn misspelled_drive() -> BuildResult<()> {
    let carrier = qudit(0)?;
    let mut control = drive_line(&carrier)?;
    drve(&mut control, square(4, 0.1)?)
}
```
"#
)]

pub use crate::{
    Argument, BuildResult, CompileOptions, LoopMode, MS, NS, Param, S, Schedule, SimOptions,
    Target, Time, US, compile, simulate, simulate_sweep, system::QuantumSystem,
};
#[cfg(feature = "macros")]
pub use crate::{classical_cost, kernel};
