// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    simulation::Complex64,
    system::{
        QuantumSystem, SystemError,
        tuning::{CouplingControl, ExchangeControl, FluxTuning, Table, TuningError},
    },
};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct Oracle {
    amplitudes: Vec<f64>,
    samples: Vec<f64>,
    source: String,
    unit: String,
    display: [String; 2],
    without_source: [String; 2],
    real: Vec<[f64; 3]>,
    phased: Vec<[f64; 4]>,
    system: SystemOracle,
    flux: FluxOracle,
}

#[derive(Deserialize)]
struct SystemOracle {
    definition: Value,
    serialized: Value,
    tuning_hz: f64,
    flux_hz: f64,
    control_hz: [f64; 2],
    failures: Vec<InvalidSystemCase>,
}

#[derive(Deserialize)]
struct InvalidSystemCase {
    name: String,
    input: Value,
    problems: Vec<(String, String)>,
}

#[derive(Deserialize)]
struct FluxOracle {
    fields: FluxFields,
    display: String,
    points: Vec<[f64; 4]>,
}

#[derive(Deserialize)]
struct FluxFields {
    ec_hz: f64,
    ej_max_hz: f64,
    asymmetry: f64,
    idle_flux: f64,
}

#[test]
fn circuit_flux_tuning_matches_python() -> Result<(), Box<dyn std::error::Error>> {
    let oracle: Oracle =
        serde_json::from_str(include_str!("../../../tests/parity/tuning_curves.json"))?;
    let expected = oracle.flux;
    let fields = expected.fields;
    let flux = FluxTuning::new(
        fields.ec_hz,
        fields.ej_max_hz,
        fields.asymmetry,
        fields.idle_flux,
        "fit",
    )?;
    assert_eq!(flux.ec_hz(), fields.ec_hz);
    assert_eq!(flux.ej_max_hz(), fields.ej_max_hz);
    assert_eq!(flux.asymmetry(), fields.asymmetry);
    assert_eq!(flux.idle_flux(), fields.idle_flux);
    assert_eq!(flux.source(), "fit");
    assert_eq!(flux.to_string(), expected.display);
    for [offset, frequency, anharmonicity, inverse] in expected.points {
        let (observed, delta) = flux.at(offset)?;
        assert!(
            (observed - frequency).abs() < 0.01,
            "{offset}: {observed} vs {frequency}"
        );
        assert!(
            (delta - anharmonicity).abs() < 0.01,
            "{offset}: {delta} vs {anharmonicity}"
        );
        assert_eq!(flux.frequency_at(offset)?, observed);
        assert_eq!(flux.anharmonicity_at(offset)?, delta);
        assert!((flux.amplitude_for(frequency)? - inverse).abs() < 1e-9);
    }
    assert!(matches!(
        flux.amplitude_for(1e3),
        Err(TuningError::FrequencyOutsideRange(_))
    ));
    assert_eq!(
        FluxTuning::new(0.0, 2e10, 0.5, 0.5, ""),
        Err(TuningError::InvalidFluxParameter("ec_hz"))
    );
    assert_eq!(
        FluxTuning::new(1e8, 2e10, 1.2, 0.5, ""),
        Err(TuningError::InvalidFluxParameter("asymmetry"))
    );
    Ok(())
}

#[test]
fn tuning_components_round_trip_python_system_files() -> Result<(), Box<dyn std::error::Error>> {
    let oracle: Oracle =
        serde_json::from_str(include_str!("../../../tests/parity/tuning_curves.json"))?;
    let expected = oracle.system;
    let system = QuantumSystem::from_dict(&expected.definition)?;
    let table = system.qudit_tuning(0).unwrap();
    assert_eq!(table.at(-0.25)?, expected.tuning_hz);
    assert!(system.qudit_tuning(2).is_none());
    assert!(system.qudit_flux_tuning(0).is_none());
    let flux = system.qudit_flux_tuning(2).unwrap();
    assert!((flux.frequency_at(-0.25)? - expected.flux_hz).abs() < 0.01);
    let exchange = system.coupling_control(2, 0).unwrap();
    assert!(matches!(exchange, CouplingControl::Exchange(_)));
    assert_eq!(exchange, system.coupling_control(0, 2).unwrap());
    assert_eq!(exchange.exchange_at(-0.25)?, expected.control_hz[0]);
    let control = system.coupling_control(2, 3).unwrap();
    assert!(matches!(control, CouplingControl::Table(_)));
    assert_eq!(control.exchange_at(-0.25)?, expected.control_hz[1]);
    assert!(system.coupling_control(0, 3).is_none());

    let saved = system.as_dict();
    assert_eq!(saved["tunings"], expected.serialized["tunings"]);
    assert_eq!(saved["controls"], expected.serialized["controls"]);
    let loaded = QuantumSystem::from_dict(&saved)?;
    assert_eq!(loaded.as_dict(), saved);
    assert_eq!(
        loaded.target()?.canonical_json(),
        system.target()?.canonical_json()
    );

    for InvalidSystemCase {
        name,
        input,
        problems,
    } in expected.failures
    {
        let SystemError::Definition(actual) = QuantumSystem::from_dict(&input).err().expect(&name)
        else {
            panic!("{name} must be a definition problem");
        };
        let observed: Vec<_> = actual.into_iter().map(|p| (p.path, p.message)).collect();
        assert_eq!(observed, problems, "{name}");
    }
    Ok(())
}

#[test]
fn tuning_curves_match_python() -> Result<(), Box<dyn std::error::Error>> {
    let oracle: Oracle =
        serde_json::from_str(include_str!("../../../tests/parity/tuning_curves.json"))?;
    let table = Table::new(
        oracle.amplitudes.clone(),
        oracle.samples.clone(),
        &oracle.source,
    )?;
    let exchange = ExchangeControl::new(
        &oracle.unit,
        oracle.amplitudes.clone(),
        oracle.samples.clone(),
        &oracle.source,
    )?;
    assert_eq!(table.amplitudes(), oracle.amplitudes);
    assert_eq!(table.values(), oracle.samples);
    assert_eq!(table.source(), oracle.source);
    assert_eq!(exchange.unit(), oracle.unit);
    assert_eq!(exchange.amplitudes(), oracle.amplitudes);
    assert_eq!(exchange.exchange_hz(), oracle.samples);
    assert_eq!(exchange.source(), oracle.source);
    assert_eq!([table.to_string(), exchange.to_string()], oracle.display);
    let table_bare = Table::new(oracle.amplitudes.clone(), oracle.samples.clone(), "")?;
    let exchange_bare = ExchangeControl::new(&oracle.unit, oracle.amplitudes, oracle.samples, "")?;
    assert_eq!(
        [table_bare.to_string(), exchange_bare.to_string()],
        oracle.without_source
    );

    for [amplitude, value, strength] in oracle.real {
        assert_eq!(table.at(amplitude)?, value, "{amplitude}");
        let point = exchange.at(amplitude)?;
        assert!(point.frequencies_hz.is_empty());
        assert!(point.anharmonicities_hz.is_empty());
        assert_eq!(point.exchange_hz, strength, "{amplitude}");
        assert_eq!(point.exchanges_hz.len(), 1);
        assert_eq!(point.exchanges_hz[&([0, 1], [1, 0])], strength);
    }
    for [re, im, expected_re, expected_im] in oracle.phased {
        let amplitude = Complex64::new(re, im);
        let actual = table.at_complex(amplitude)?;
        assert!((actual.real - expected_re).abs() < 1e-8);
        assert!((actual.imaginary - expected_im).abs() < 1e-8);
        let point = exchange.at_complex(amplitude)?;
        assert_eq!(point.exchange_hz, actual);
        assert_eq!(point.exchanges_hz[&([0, 1], [1, 0])], actual);
    }
    assert!(table.at(f64::NAN)?.is_nan());
    for outside in [-1.5, 1.5, f64::INFINITY] {
        assert!(matches!(
            table.at(outside),
            Err(TuningError::OutsideTable { .. })
        ));
    }
    assert!(matches!(
        exchange.at_complex(Complex64::new(1.0, 1.0)),
        Err(TuningError::OutsideTable { .. })
    ));
    Ok(())
}

#[test]
fn invalid_tuning_data_are_refused() {
    use TuningError::{
        InvalidAmplitudes, MissingIdlePoint, MissingUnit, NonfiniteValues, SizeMismatch,
    };

    assert_eq!(
        Table::new(vec![0.0], vec![1.0], ""),
        Err(SizeMismatch {
            amplitudes: 1,
            values: 1
        })
    );
    assert_eq!(
        Table::new(vec![0.0, 0.0], vec![1.0, 2.0], ""),
        Err(InvalidAmplitudes)
    );
    assert_eq!(
        Table::new(vec![0.0, f64::INFINITY], vec![1.0, 2.0], ""),
        Err(InvalidAmplitudes)
    );
    assert_eq!(
        Table::new(vec![1.0, 2.0], vec![1.0, 2.0], ""),
        Err(MissingIdlePoint)
    );
    assert_eq!(
        Table::new(vec![0.0, 1.0], vec![1.0, f64::NAN], ""),
        Err(NonfiniteValues)
    );
    assert_eq!(
        ExchangeControl::new("", vec![0.0, 1.0], vec![1.0, 2.0], ""),
        Err(MissingUnit)
    );
}
