// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

#![cfg(feature = "macros")]

use cudaq_pulse::prelude::*;

#[kernel]
fn first_pulse() -> BuildResult<()> {
    let qubit = qudit(0)?;
    let mut control = drive_line(&qubit)?;
    let amplitude = Param::<f64>::new(0, "amplitude");
    drive(&mut control, square(4, &amplitude)?)
}

#[test]
fn prelude_supplies_the_imports_for_a_bare_name_kernel() {
    let system = QuantumSystem::from_spec("transmon_surface17").unwrap();
    let target = system.target().unwrap();
    let recorded = first_pulse(&target).unwrap();
    let compiled = compile(&recorded, &CompileOptions::default()).unwrap();
    let scheduled = compiled.lower(&[Argument::Float(0.1)]).unwrap();
    assert_eq!(scheduled.duration_cycles().unwrap(), 4);
}
