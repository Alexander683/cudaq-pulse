// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::f64::consts::PI;

use cudaq_pulse::{
    Argument, BuildResult, CompileOptions, Gate, GateCalibration, Kernel, NS, Param, Target, Time,
    compile, kernel, system::QuantumSystem,
};
use serde_json::json;

// [docs:probe]
fn measure(chip: &Target) -> BuildResult<Kernel<'_>> {
    Kernel::new("measure", chip, |kernel| {
        let qudit = kernel.qudit(0)?;
        let mut readout = kernel.readout_line(&qudit)?;
        let envelope = kernel.square(400, 0.05)?;
        let probe = kernel.probe(&mut readout, envelope)?;
        let weights = kernel.square_complex(320, 1.0, 0.0)?;
        let threshold = Param::<f64>::new(0, "threshold");
        let levels = [
            [0.0.into(), 0.0.into(), threshold.expr()],
            [1.0.into(), 0.0.into(), 0.0.into()],
        ];
        kernel.acquire_with_level_expressions(probe, weights, 64, &levels)?;
        Ok(())
    })
}
// [/docs:probe]

// [docs:detune]
fn detune(chip: &Target, length: i64) -> BuildResult<Kernel<'_>> {
    Kernel::new("detune", chip, |kernel| {
        let a = kernel.qudit(0)?;
        let d = kernel.qudit(1)?;
        let mut tuning = kernel.coupling_line(&[a])?;
        let mut pair = kernel.coupling_line(&[a, d])?;
        let mut drive = kernel.drive_line(&a)?;
        let amplitude = Param::<f64>::new(0, "amplitude");
        let forward = kernel.square(length, amplitude.expr())?;
        let back = kernel.square(length, -amplitude.expr())?;
        kernel.drive_coupling(&mut tuning, forward)?;
        kernel.drive_coupling(&mut tuning, back)?;
        kernel.sync(&mut [
            (&mut tuning).into(),
            (&mut pair).into(),
            (&mut drive).into(),
        ])?;
        kernel.wait(&mut pair, NS.checked_scale(20.0)?)
    })
}
// [/docs:detune]

// [docs:t_state]
fn t_state(chip: &Target) -> BuildResult<Kernel<'_>> {
    Kernel::new("t_state", chip, |kernel| {
        let qudit = kernel.qudit(0)?;
        let mut drive = kernel.drive_line(&qudit)?;
        let half_y = drive.calibration(kernel, Gate::Y90, [0, 1])?;
        let phase = drive.calibration(kernel, Gate::T, [0, 1])?;
        kernel.drive_calibrated(&mut drive, half_y)?;
        kernel.drive_calibrated(&mut drive, phase)
    })
}
// [/docs:t_state]

// [docs:samples]
fn raw<'a>(chip: &'a Target, samples_1ghz: &[f64]) -> BuildResult<Kernel<'a>> {
    Kernel::new("raw", chip, |kernel| {
        let qudit = kernel.qudit(0)?;
        let mut drive = kernel.drive_line(&qudit)?;
        // A 1 GHz sample clock with a 2 GHz program clock.
        let envelope = kernel.custom_samples_at_rate(samples_1ghz, Some([1, 2]))?;
        kernel.drive(&mut drive, envelope)
    })
}
// [/docs:samples]

// [docs:compose]
fn combined(chip: &Target, duration: Time) -> BuildResult<Kernel<'_>> {
    Kernel::new("combined", chip, |kernel| {
        let qudit = kernel.qudit(0)?;
        let mut drive = kernel.drive_line(&qudit)?;
        let wide = kernel.gaussian(duration.clone(), 0.5, NS.checked_scale(8.0)?)?;
        let narrow = kernel.gaussian(duration, 0.3, NS.checked_scale(5.0)?)?;
        let combined = kernel.wf_add(wide, narrow)?;
        let scaled = kernel.wf_scale(wide, 0.5)?;
        let inverted = kernel.wf_neg(wide)?;
        kernel.drive(&mut drive, combined)?;
        kernel.drive(&mut drive, scaled)?;
        kernel.drive(&mut drive, inverted)
    })
}
// [/docs:compose]

// [docs:derivative]
fn x90(chip: &Target) -> BuildResult<Kernel<'_>> {
    Kernel::new("x90", chip, |kernel| {
        let qudit = kernel.qudit(0)?;
        let mut drive = kernel.drive_line(&qudit)?;
        let amp = Param::<f64>::new(0, "amp");
        let beta = Param::<f64>::new(1, "beta");
        let envelope = kernel.cosine(40, 1.0)?;
        let i = kernel.wf_scale(envelope, amp.expr())?;
        let derivative = kernel.derivative(envelope)?;
        let q = kernel.wf_scale_complex(derivative, 0.0, beta.expr())?;
        let drag = kernel.wf_add(i, q)?;
        kernel.drive(&mut drive, drag)
    })
}
// [/docs:derivative]

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let chip = Target::from_json(include_str!("../targets/transmon_surface17.json"))?;
    let options = CompileOptions::default();
    docs_snippets::region("probe"); // docs:hide
    let probe = compile(&measure(&chip)?, &options)?.lower(&[Argument::Float(0.2)])?;
    let detail = probe.detail()?;
    let window = &detail.acquisitions[0];
    assert_eq!(window.window_start_cycles, Some(64));
    assert_eq!(window.window_cycles, Some(320));
    assert_eq!(window.levels[0], [0.0, 0.0, 0.2]);
    docs_snippets::region("detune"); // docs:hide
    let pair = Target::from_json(include_str!("../targets/operations_detune.json"))?;
    let _ = compile(&detune(&pair, 60)?, &options)?.lower(&[Argument::Float(0.31)])?;
    docs_snippets::region("t_state"); // docs:hide
    let _ = compile(&t_state(&chip)?, &options)?.lower(&[])?;
    docs_snippets::region("samples"); // docs:hide
    let samples = [0.0, 0.25, 0.75, 1.0, 1.0, 0.75, 0.25, 0.0];
    let program = compile(&raw(&chip, &samples)?, &options)?.lower(&[])?;
    assert_eq!(program.timing()?.scheduled_line_end_cycles(), 16);

    // [docs:calibrated_area]
    docs_snippets::region("calibrated_area"); // docs:hide
    let measured = 1.03; // rad/ns at amplitude 1
    let tuned = QuantumSystem::from_dict(&json!({
        "format": "cudaq-pulse.system/1",
        "name": "chip",
        "model": {"kind": "transmon"},
        "qudits": [{
            "index": 0,
            "frequency_hz": 5.0e9,
            "anharmonicity_hz": -2.0e8,
            "t1_us": 0.0,
            "t2_star_us": 0.0,
            "drive": {"kind": "microwave", "amplitude_scale_rad_per_ns": measured},
            "calibrations": [{"gate": "x", "duration_ns": 40.0, "sigma_ns": 10.0, "area_rad": PI * 1.004}],
        }],
    }))?;
    let target = tuned.target()?;
    let Some(GateCalibration::Drag(pulse)) = target.gate_calibration(0, Gate::X, [0, 1]) else {
        panic!("the device needs its X calibration");
    };
    println!("{:.8}", pulse.amplitude);
    // [/docs:calibrated_area]

    // [docs:area_sweep]
    docs_snippets::region("area_sweep"); // docs:hide
    #[kernel]
    fn rabi() -> BuildResult<()> {
        let qudit = qudit(0)?;
        let mut drive = drive_line(&qudit)?;
        let area = Param::<f64>::new(0, "area");
        drive_gaussian_area(&mut drive, NS.checked_scale(40.0)?, &area)
    }

    let system = QuantumSystem::from_spec("transmon_surface17")?;
    let target = system.target()?;
    let compiled = compile(&rabi(&target)?, &CompileOptions::default())?;
    for step in 0..=50 {
        let area = -PI + 2.0 * PI * f64::from(step) / 50.0;
        let program = compiled.lower(&[Argument::Float(area)])?;
        assert_eq!(program.duration_cycles()?, 80);
    }
    // [/docs:area_sweep]

    // [docs:area_length_sweep]
    docs_snippets::region("area_length_sweep"); // docs:hide
    #[kernel]
    fn rabi_length() {
        let qudit = qudit(0)?;
        let mut drive = drive_line(&qudit)?;
        let area = Param::<f64>::new(0, "area");
        drive_gaussian_area_with_ceiling(&mut drive, 0.05, &area)?;
    }

    let compiled = compile(&rabi_length(&target)?, &CompileOptions::default())?;
    let mut lengths = Vec::new();
    for step in 1..=4 {
        let area = PI * f64::from(step) / 4.0;
        lengths.push(
            compiled
                .lower(&[Argument::Float(area)])?
                .duration_cycles()?,
        );
    }
    assert_eq!(lengths, [53, 106, 158, 211]);
    // [/docs:area_length_sweep]

    docs_snippets::region("compose"); // docs:hide
    let _ = compile(&combined(&chip, NS.checked_scale(40.0)?)?, &options)?.lower(&[])?;
    docs_snippets::region("derivative"); // docs:hide
    let _ =
        compile(&x90(&chip)?, &options)?.lower(&[Argument::Float(0.2), Argument::Float(0.5)])?;
    Ok(())
}
