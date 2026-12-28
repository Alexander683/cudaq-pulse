// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::{
    Gate, ReadoutCalibration,
    system::{Calibration, CalibrationPulse, DragPulse, FluxCZ, QuantumSystem, VirtualZ},
};
use serde::Deserialize;
use serde_json::Value;

type PulseFields = BTreeMap<String, Option<f64>>;

#[derive(Deserialize)]
struct Expected {
    system: Value,
    qudit_calibrations: Vec<String>,
    couplings: Vec<String>,
    coupling_calibrations: Vec<String>,
    qudit_pulses: Vec<PulseFields>,
    coupling_pulses: Vec<PulseFields>,
    edited_pulses: Vec<PulseFields>,
    residual_zz: Vec<String>,
    readout_crosstalk: Vec<String>,
}

fn strings<T: ToString>(values: &[T]) -> Vec<String> {
    values.iter().map(ToString::to_string).collect()
}

fn expected() -> Expected {
    serde_json::from_str(include_str!(
        "../../../tests/parity/coupling_calibration_display.json"
    ))
    .unwrap()
}

#[test]
fn calibrations_and_interactions_display_match_python() {
    let expected = expected();
    let system = QuantumSystem::from_dict(&expected.system).unwrap();
    let coupling = system.coupling(0, 2).unwrap();
    assert_eq!(
        vec![
            system.coupling(0, 1).unwrap().to_string(),
            coupling.to_string(),
        ],
        expected.couplings,
    );
    assert_eq!(
        strings(&system.qudit(0).unwrap().calibrations),
        expected.qudit_calibrations
    );
    assert_eq!(
        strings(&coupling.calibrations),
        expected.coupling_calibrations
    );
    assert_eq!(strings(system.residual_zz()), expected.residual_zz);
    assert_eq!(
        strings(system.readout_crosstalk()),
        expected.readout_crosstalk
    );
}

fn published_fields(calibration: &Calibration) -> PulseFields {
    serde_json::from_value(Value::Object(calibration.fields().clone())).unwrap()
}

#[test]
fn typed_pulses_round_trip_and_edit_like_python() {
    let expected = expected();
    let mut source = expected.system;
    let system = QuantumSystem::from_dict(&source).unwrap();
    let qudit = system.qudit(0).unwrap();
    let coupling = system.coupling(0, 2).unwrap();
    let mut authored = Vec::new();
    for ((gate, calibration), fields) in [Gate::X, Gate::X90, Gate::Z, Gate::Readout]
        .into_iter()
        .zip(&qudit.calibrations)
        .chain([Gate::Cz, Gate::Cz].into_iter().zip(&coupling.calibrations))
        .zip(
            expected
                .qudit_pulses
                .iter()
                .chain(&expected.coupling_pulses),
        )
    {
        let pulse = calibration.pulse().unwrap();
        let round_trip = Calibration::from_pulse(gate, calibration.transition, pulse).unwrap();
        assert_eq!(published_fields(&round_trip), *fields);
        assert_eq!(round_trip.transition, calibration.transition);
        authored.push(round_trip.as_value());
    }
    source["qudits"][0]["calibrations"] = Value::Array(authored[..4].to_vec());
    source["couplings"][1]["calibrations"] = Value::Array(authored[4..].to_vec());
    let reloaded = QuantumSystem::from_dict(&source).unwrap();
    let x = reloaded.qudit(0).unwrap().gate("x", [0, 1]).unwrap();
    let CalibrationPulse::Drag(x) = x.pulse().unwrap() else {
        panic!("expected a DRAG pulse");
    };
    let cz = &reloaded.coupling(0, 2).unwrap().calibrations[0];
    let CalibrationPulse::FluxCZ(cz) = cz.pulse().unwrap() else {
        panic!("expected a controlled-Z calibration");
    };

    let readout = qudit.gate("readout", [0, 1]).unwrap();
    let CalibrationPulse::Readout(readout) = readout.pulse().unwrap() else {
        panic!("expected a readout pulse");
    };
    let edits = [
        (
            Gate::X,
            CalibrationPulse::Drag(DragPulse {
                area_rad: Some(3.25),
                ..x
            }),
        ),
        (
            Gate::Z,
            CalibrationPulse::VirtualZ(VirtualZ { phase_rad: 0.25 }),
        ),
        (
            Gate::Readout,
            CalibrationPulse::Readout(ReadoutCalibration {
                integration_ns: None,
                ..readout
            }),
        ),
        (
            Gate::Cz,
            CalibrationPulse::FluxCZ(FluxCZ {
                buffer_ns: Some(1.0),
                ..cz
            }),
        ),
    ];
    for ((gate, pulse), fields) in edits.into_iter().zip(expected.edited_pulses) {
        let calibration = Calibration::from_pulse(gate, None, pulse).unwrap();
        assert_eq!(published_fields(&calibration), fields);
    }
    let contradictory = CalibrationPulse::Drag(DragPulse {
        amplitude: Some(0.5),
        ..x
    });
    let error = Calibration::from_pulse(Gate::X, None, contradictory).unwrap_err();
    assert_eq!(error.problems()[0].path, "calibrations[0]");
    assert!(
        error
            .to_string()
            .contains("a DRAG pulse uses amplitude or area_rad")
    );
    assert!(Calibration::from_pulse(Gate::X, None, edits[1].1).is_err());
    assert!(Calibration::from_pulse(Gate::Z, Some([2, 1]), edits[1].1).is_err());
    let nonfinite = CalibrationPulse::VirtualZ(VirtualZ {
        phase_rad: f64::NAN,
    });
    let error = Calibration::from_pulse(Gate::Z, None, nonfinite).unwrap_err();
    assert_eq!(error.problems()[0].path, "calibrations[0].phase_rad");
}
