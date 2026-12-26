// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::{
    ClassicalType,
    classical::calibration_loop::{Estimate, EstimateLog, LoopError, ParameterStore, Update},
    system::{Problem, ProblemKind},
    wire::Value,
};

#[test]
fn parameter_updates_preserve_order_and_advance_each_version() -> Result<(), LoopError> {
    let mut store = ParameterStore::new([("amplitude", 0.157), ("wait_ns", 2000.0)])?;
    assert_eq!(store.values(&["wait_ns", "amplitude"])?, [2000.0, 0.157]);
    let failed = store.update([("amplitude", 0.161), ("wait_ns", f64::NAN)], Some(3));
    assert!(matches!(failed, Err(LoopError::NonFiniteParameter { .. })));
    assert_eq!(store.version(), 3);
    assert_eq!(store.history()[2].iteration, Some(3));
    assert_eq!(store.history()[2].name, "amplitude");
    assert_eq!(store.values(&["wait_ns", "amplitude"])?, [2000.0, 0.161]);
    assert!(matches!(
        store.get("missing"),
        Err(LoopError::MissingParameter(_))
    ));
    let snapshot = store.snapshot();
    store.set("wait_ns", 2500.0, Some(4))?;
    assert_eq!(store.version(), 4);
    assert_eq!(snapshot["wait_ns"], 2000.0);
    Ok(())
}

#[test]
fn parameter_reader_answers_with_the_current_value_within_bounds() -> Result<(), LoopError> {
    let mut store = ParameterStore::new([("wait_ns", 20.0)])?;
    let reader = store.reader("wait_ns", 1, 40.0, Some([10.0, 50.0]))?;
    let function = reader.function();
    assert_eq!(function.name, "read_wait_ns");
    assert_eq!(function.link, 1);
    assert_eq!(function.maximum_ns, 40.0);
    assert_eq!(function.results, [ClassicalType::F64]);
    assert_eq!(reader.answer(&store)?, Value::F64(vec![20.0]));
    store.set("wait_ns", 90.0, None)?;
    assert_eq!(reader.answer(&store)?, Value::F64(vec![50.0]));
    assert!(matches!(
        store.reader("wait_ns", 0, 0.0, Some([50.0, 10.0])),
        Err(LoopError::InvalidBounds)
    ));
    Ok(())
}

#[test]
fn estimate_log_reads_python_format_and_computes_tracking_error() -> Result<(), LoopError> {
    let python_json = r#"[
        {"iteration": 0, "name": "t1_us", "value": 21.3, "truth": 20.0, "time_s": 0.0},
        {"iteration": 1, "name": "t1_us", "value": 19.4, "truth": 20.0},
        {"iteration": 2, "name": "t1_us", "value": 20.2, "truth": 20.0}
    ]"#;
    let mut log = EstimateLog::from_json(python_json)?;
    assert_eq!(log.to_string(), "<EstimateLog of 3 estimates of t1_us>");
    assert_eq!(
        log.series("t1_us")
            .map(|entry| entry.iteration)
            .collect::<Vec<_>>(),
        [0, 1, 2]
    );
    assert!((log.tracking_error("t1_us")? - 0.834_665_601_703_261).abs() < 1e-12);
    log.record(Estimate {
        iteration: 3,
        name: "t1_us".into(),
        value: 500.0,
        truth: None,
        uncertainty: Some(0.2),
        time_s: None,
    });
    assert!((log.tracking_error("t1_us")? - 0.834_665_601_703_261).abs() < 1e-12);
    assert_eq!(EstimateLog::from_json(&log.to_json()?)?, log);
    assert!(EstimateLog::from_json(r#"[{"iteration": 1, "name": "t1_us"}]"#).is_err());
    assert!(matches!(
        log.tracking_error("frequency"),
        Err(LoopError::MissingTruth(_))
    ));
    Ok(())
}

#[test]
fn calibration_records_and_diagnostics_match_python_display() -> Result<(), LoopError> {
    let mut store = ParameterStore::new([("zed", 1.0), ("alpha", -0.0), ("echo'Ω", 8e-7)])?;
    let initial = store.to_string();
    store.set("zed", 12.5, Some(7))?;
    let quoted_update = Update {
        name: "echo'\"Ω\n".into(),
        value: 5e19,
        version: 9,
        iteration: Some(-1),
    };
    let estimate = Estimate {
        iteration: 0,
        name: "t1_us".into(),
        value: 21.3,
        uncertainty: None,
        truth: None,
        time_s: None,
    };
    let estimate_with_extras = Estimate {
        iteration: 2,
        name: "line'Ω".into(),
        value: -0.0,
        uncertainty: Some(2e-7),
        truth: Some(20.0),
        time_s: Some(3.5),
    };
    let problem = |message: &str, path: &str, fix: Option<&str>| Problem {
        path: path.into(),
        kind: ProblemKind::Invalid,
        message: message.into(),
        fix: fix.map(str::to_owned),
    };
    let actual = BTreeMap::from([
        ("empty store", ParameterStore::default().to_string()),
        ("initial store", initial),
        ("updated store", store.to_string()),
        ("initial update", store.history()[1].to_string()),
        ("later update", store.history()[3].to_string()),
        ("quoted update", quoted_update.to_string()),
        ("estimate with absent extras", estimate.to_string()),
        ("estimate with all extras", estimate_with_extras.to_string()),
        (
            "problem with path and fix",
            problem(
                "duration must be positive",
                "controllers[0].duration",
                Some("choose a positive duration"),
            )
            .to_string(),
        ),
        (
            "problem with neither path nor fix",
            problem("bad declaration", "", None).to_string(),
        ),
        (
            "problem with empty fix",
            problem("unknown program", "name", Some("")).to_string(),
        ),
        (
            "problem with fix only",
            problem("bad declaration", "", Some("remove the extra field")).to_string(),
        ),
    ]);
    let expected: BTreeMap<&str, String> = serde_json::from_str(include_str!(
        "../../../tests/parity/calibration_record_display.json"
    ))
    .unwrap();
    assert_eq!(actual, expected);
    Ok(())
}
