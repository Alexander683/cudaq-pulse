// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeSet;

use cudaq_pulse::{
    BuildResult, CompileOptions, Expr, Schedule, StoredGate, compile, kernel,
    system::{
        QuantumSystem,
        transmon::{CZ_LAYERS, transmon_surface17_flux_cz},
    },
};
use serde_json::Value;

#[test]
fn surface17_calibration_selectors_use_the_published_pairs_and_definition()
-> Result<(), Box<dyn std::error::Error>> {
    #[kernel]
    fn flux_cz(gate: &StoredGate, values: &[(&str, Expr)]) -> BuildResult<()> {
        let auxiliary = qudit(10)?;
        let data = qudit(3)?;
        call_gate(gate, &[auxiliary, data], values)?;
        Ok(())
    }

    let mut system = QuantumSystem::from_spec("transmon_surface17")?;
    for layer in CZ_LAYERS {
        let mut used = BTreeSet::new();
        for [auxiliary, data] in layer {
            assert!(used.insert(auxiliary) && used.insert(data));
            assert_eq!(
                system.coupling(auxiliary, data).unwrap().qudits,
                [auxiliary, data]
            );
        }
    }

    let published: Value = serde_json::from_str(include_str!(
        "../../../examples/rust/targets/flux_cz_shipped.json"
    ))?;
    let source = transmon_surface17_flux_cz();
    assert_eq!(
        Some(source),
        published["calibration_definitions"]["cz"].as_str()
    );
    let mut definitions = system.mlir_definitions().clone();
    definitions.insert("cz".into(), source.into());
    system.replace_mlir_definitions(definitions)?;

    let target = system.target()?;
    let values = [
        ("amplitude", (-0.3015).into()),
        ("transition", (-0.2985).into()),
        ("park", 0.2003.into()),
        ("phase_aux", 0.0.into()),
        ("phase_data", 0.0.into()),
        ("plateau", 51.into()),
        ("step", 2.into()),
        ("ramp", 32.into()),
        ("buffer", 8.into()),
    ];
    let gate = system.gate("cz")?;
    let kernel = flux_cz(&target, &gate, &values)?;
    let options = CompileOptions {
        schedule: Schedule::Asap,
        ..CompileOptions::default()
    };
    let placed = compile(&kernel, &options)?.lower(&[])?;
    assert_eq!(placed.duration_cycles()?, 185);
    assert_eq!(
        placed
            .schedule()?
            .iter()
            .filter(|event| event.operation() == Some("drive"))
            .count(),
        10,
    );
    Ok(())
}
