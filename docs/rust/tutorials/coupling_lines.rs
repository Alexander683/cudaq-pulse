// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    Argument, BuildResult, CompileError, CompileOptions, CompiledKernel, CouplingPlacement,
    CouplingPump, Detail, Error, ErrorKind, Gate, NS, Param, Scheduled, Target, compile,
    export::ExportOptions, kernel,
};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct CouplingOutput {
    controller: i64,
    grid_cycles: u64,
    limits: VoltageLimits,
}

#[derive(Deserialize)]
struct VoltageLimits {
    amplitude_per_volt: f64,
    max_volts: f64,
}

impl CouplingOutput {
    fn placement(&self) -> CouplingPlacement {
        CouplingPlacement {
            controller: Some(self.controller),
            grid_cycles: self.grid_cycles,
            ..CouplingPlacement::default()
        }
    }
}

// [docs:transmon_line]
fn compile_detuned_ramsey(
    target: &Target,
    placement: CouplingPlacement,
) -> Result<CompiledKernel, Box<dyn std::error::Error>> {
    #[kernel]
    fn detuned_ramsey(placement: CouplingPlacement) -> BuildResult<()> {
        let z2 = qudit(14)?;
        let mut flux = coupling_line_with_placement(&[z2], placement)?;
        let mut control = drive_line(&z2)?;
        let x90 = drive_calibration(&control, Gate::X90, [0, 1])?;
        drive_calibrated(&mut control, x90)?;
        sync(&mut flux, &mut control)?;
        let amplitude = Param::<f64>::new(0, "flux");
        let detune = gaussian_square(
            NS.checked_scale(80.0)?,
            amplitude.expr(),
            NS.checked_scale(8.0)?,
            NS.checked_scale(40.0)?,
        )?;
        drive_coupling(&mut flux, detune)?;
        sync(&mut flux, &mut control)?;
        drive_calibrated(&mut control, x90)
    }
    let kernel = detuned_ramsey(target, placement)?;
    Ok(compile(&kernel, &CompileOptions::default())?)
}
// [/docs:transmon_line]

// [docs:cat_line]
fn compile_hold(
    target: &Target,
    placement: CouplingPlacement,
) -> Result<CompiledKernel, Box<dyn std::error::Error>> {
    #[kernel]
    fn hold(placement: CouplingPlacement) -> BuildResult<()> {
        let storage = qudit(0)?;
        let buffer = qudit(1)?;
        let mut pump = coupling_line_with_placement(&[storage, buffer], placement)?;
        let mut buffer_drive = drive_line(&buffer)?;
        let tone = coupling_tone(
            &pump,
            CouplingPump {
                frequency_hz: 1.0e9,
                followers: [(0, 2), (1, -1)],
            },
        )?;
        sync(&mut pump, &mut buffer_drive)?;
        let amplitude = Param::<f64>::new(0, "pump");
        let pulse = gaussian_square(
            NS.checked_scale(200.0)?,
            amplitude.expr(),
            NS.checked_scale(8.0)?,
            NS.checked_scale(160.0)?,
        )?;
        drive_coupling_with_tone(&mut pump, pulse, tone)?;
        drive(&mut buffer_drive, square(NS.checked_scale(200.0)?, 0.1)?)
    }
    let kernel = hold(target, placement)?;
    Ok(compile(&kernel, &CompileOptions::default())?)
}
// [/docs:cat_line]

fn output(
    input: &str,
    carriers: &[i64],
) -> Result<(Target, CouplingOutput), Box<dyn std::error::Error>> {
    let target = Target::from_json(input)?;
    let facts: Value = serde_json::from_str(input)?;
    let line = facts["coupling_lines"]
        .as_array()
        .ok_or("target coupling lines")?
        .iter()
        .find(|line| line["qudits"] == serde_json::json!(carriers))
        .ok_or("declared coupling output")?;
    Ok((target, serde_json::from_value(line.clone())?))
}

fn show_lines(
    program: &Scheduled,
    coupling_carriers: &[i64],
) -> Result<(), Box<dyn std::error::Error>> {
    let Detail { lines, .. } = program.detail()?;
    assert_eq!(lines.len(), 2);
    assert_eq!(lines[0].role, "coupling");
    assert_eq!(lines[1].role, "drive");
    println!("0 coupling {coupling_carriers:?}");
    println!("1 drive [{}]", lines[1].qudit.ok_or("drive carrier")?);
    Ok(())
}

fn show_voltage_limit(
    lowered: Result<Scheduled, CompileError>,
) -> Result<(), Box<dyn std::error::Error>> {
    let Err(error) = lowered else {
        return Err("expected the coupling drive to exceed its voltage limits".into());
    };
    let CompileError::Native {
        error: Error::ControllerLimit { violations },
        ..
    } = error
    else {
        return Err(error.into());
    };
    println!("the program does not fit the control system:");
    for violation in violations {
        println!("  {violation}");
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    docs_snippets::region("transmon_line");
    let transmons = Target::from_json(include_str!("../targets/transmon_surface17.json"))?;
    let ramsey = compile_detuned_ramsey(&transmons, CouplingPlacement::default())?;
    let program = ramsey.lower(&[Argument::Float(0.05)])?;
    show_lines(&program, &[14])?;

    docs_snippets::region("cat_line");
    let cats = Target::from_json(include_str!("../targets/cat_chain_2.json"))?;
    let pump = compile_hold(&cats, CouplingPlacement::default())?;
    let program = pump.lower(&[Argument::Float(0.05)])?;
    show_lines(&program, &[0, 1])?;

    // [docs:output]
    docs_snippets::region("output"); // docs:hide
    let (transmons, flux) = output(
        include_str!("../targets/coupling_lines_transmons_wired.json"),
        &[14],
    )?;
    let (cats, pump) = output(
        include_str!("../targets/coupling_lines_cat-qubits_wired.json"),
        &[0, 1],
    )?;
    let ramsey = compile_detuned_ramsey(&transmons, flux.placement())?;
    let hold = compile_hold(&cats, pump.placement())?;
    let safe_flux = ramsey.lower(&[Argument::Float(0.05)])?;
    let safe_pump = hold.lower(&[Argument::Float(0.05)])?;
    println!(
        "coupling {} {} {}",
        flux.controller, flux.limits.amplitude_per_volt, flux.limits.max_volts
    );
    // [/docs:output]

    // [docs:transmon_limits]
    docs_snippets::region("transmon_limits"); // docs:hide
    show_voltage_limit(ramsey.lower(&[Argument::Float(0.1)]))?;
    // [/docs:transmon_limits]

    // [docs:cat_limits]
    docs_snippets::region("cat_limits"); // docs:hide
    show_voltage_limit(hold.lower(&[Argument::Float(0.1)]))?;
    // [/docs:cat_limits]

    // [docs:export_refusal]
    docs_snippets::region("export_refusal"); // docs:hide
    for (name, target, program) in [
        ("transmon_surface17", &transmons, &safe_flux),
        ("cat_chain:2", &cats, &safe_pump),
    ] {
        let Err(error) = program.export_v2(&ExportOptions::new(name, target)) else {
            panic!("controller export accepted the coupling line for {name}");
        };
        assert_eq!(error.kind(), ErrorKind::Unsupported);
        assert!(
            error
                .to_string()
                .contains("this program holds a coupling line")
        );
    }
    println!("this program holds a coupling line, which is not exported");
    // [/docs:export_refusal]
    Ok(())
}
