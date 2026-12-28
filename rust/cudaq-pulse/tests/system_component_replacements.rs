// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::system::{
    Amplifier, Drive, FluorescenceReadout,
    tuning::{ExchangeControl, FluxTuning, Table},
};
use serde_json::{Value, json};

#[test]
fn system_component_replacements_match_python() -> Result<(), Box<dyn std::error::Error>> {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/system_component_replacements.json"
    ))?;
    let components = &fixture["components"];
    let amplitude = fixture["amplitude"].as_f64().unwrap();

    for (name, microwave) in [("drive", false), ("microwave", true)] {
        let case = &components[name];
        let original = Drive {
            microwave,
            amplitude_scale_rad_per_ns: case["before"]["amplitude_scale_rad_per_ns"].as_f64(),
        };
        let edited = Drive {
            amplitude_scale_rad_per_ns: case["changes"]["amplitude_scale_rad_per_ns"].as_f64(),
            ..original.clone()
        };
        assert_eq!(edited.microwave, original.microwave);
        assert_eq!(
            json!({"amplitude_scale_rad_per_ns": edited.amplitude_scale_rad_per_ns}),
            case["after"]
        );
    }

    let case = &components["amplifier"];
    let original = Amplifier::new(
        case["before"]["gain_db"].as_f64().unwrap(),
        case["before"]["noise_temperature_k"].as_f64().unwrap(),
    );
    let edited = Amplifier::new(
        case["changes"]["gain_db"].as_f64().unwrap(),
        original.noise_temperature_k,
    );
    assert_eq!(
        json!({"gain_db": edited.gain_db, "noise_temperature_k": edited.noise_temperature_k}),
        case["after"]
    );

    let case = &components["fluorescence"];
    let original = FluorescenceReadout::new(
        case["before"]["error_1to0"].as_f64().unwrap(),
        case["before"]["error_0to1"].as_f64().unwrap(),
    )?;
    let edited = FluorescenceReadout::new(
        case["changes"]["error_1to0"].as_f64().unwrap(),
        original.error_0to1,
    )?;
    assert_eq!(
        json!({"error_1to0": edited.error_1to0, "error_0to1": edited.error_0to1}),
        case["after"]
    );

    let decode = |value: &Value| serde_json::from_value::<Vec<f64>>(value.clone());
    let case = &components["table"];
    let original = Table::new(
        decode(&case["before"]["amplitudes"])?,
        decode(&case["before"]["values"])?,
        case["before"]["source"].as_str().unwrap(),
    )?;
    let edited = Table::new(
        original.amplitudes().to_vec(),
        decode(&case["changes"]["values"])?,
        original.source(),
    )?;
    assert_eq!(
        json!({"amplitudes": edited.amplitudes(), "values": edited.values(), "source": edited.source()}),
        case["after"]
    );
    assert_eq!(edited.at(amplitude)?, case["at"].as_f64().unwrap());

    let case = &components["exchange"];
    let original = ExchangeControl::new(
        case["before"]["unit"].as_str().unwrap(),
        decode(&case["before"]["amplitudes"])?,
        decode(&case["before"]["exchange_hz"])?,
        case["before"]["source"].as_str().unwrap(),
    )?;
    let edited = ExchangeControl::new(
        case["changes"]["unit"].as_str().unwrap(),
        original.amplitudes().to_vec(),
        decode(&case["changes"]["exchange_hz"])?,
        original.source(),
    )?;
    assert_eq!(
        json!({
            "unit": edited.unit(),
            "amplitudes": edited.amplitudes(),
            "exchange_hz": edited.exchange_hz(),
            "source": edited.source(),
        }),
        case["after"]
    );
    assert_eq!(
        edited.at(amplitude)?.exchange_hz,
        case["at"].as_f64().unwrap()
    );

    let case = &components["flux"];
    let original = FluxTuning::new(
        case["before"]["ec_hz"].as_f64().unwrap(),
        case["before"]["ej_max_hz"].as_f64().unwrap(),
        case["before"]["asymmetry"].as_f64().unwrap(),
        case["before"]["idle_flux"].as_f64().unwrap(),
        case["before"]["source"].as_str().unwrap(),
    )?;
    let edited = FluxTuning::new(
        original.ec_hz(),
        original.ej_max_hz(),
        original.asymmetry(),
        case["changes"]["idle_flux"].as_f64().unwrap(),
        case["changes"]["source"].as_str().unwrap(),
    )?;
    assert_eq!(
        json!({
            "ec_hz": edited.ec_hz(),
            "ej_max_hz": edited.ej_max_hz(),
            "asymmetry": edited.asymmetry(),
            "idle_flux": edited.idle_flux(),
            "source": edited.source(),
        }),
        case["after"]
    );
    assert!((edited.frequency_at(amplitude)? - case["at"].as_f64().unwrap()).abs() < 0.01);
    Ok(())
}
