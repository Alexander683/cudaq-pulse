// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{
    collections::BTreeMap,
    env, fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

use cudaq_pulse::{
    controller,
    controller::{
        ControllerDescription, ControllerDescriptionError, ControllerWiring, DriveLine,
        PeerLatency, ReadoutLine, installed_descriptions,
    },
    system::QuantumSystem,
};
use serde_json::{Map, Value, json};

struct TemporaryDirectory(PathBuf);

impl TemporaryDirectory {
    fn new() -> Result<Self, std::io::Error> {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        let path = env::temp_dir().join(format!(
            "cudaq-pulse-controller-{}-{}",
            std::process::id(),
            stamp.as_nanos(),
        ));
        fs::create_dir(&path)?;
        Ok(Self(path))
    }
}

impl Drop for TemporaryDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn fixture() -> Value {
    serde_json::from_str(include_str!(
        "../../../tests/parity/controller_description.json"
    ))
    .unwrap()
}

#[test]
fn installed_and_file_controller_descriptions_match_python()
-> Result<(), Box<dyn std::error::Error>> {
    let reference = fixture();
    assert_eq!(installed_descriptions(), ["reference.controller"]);
    let installed = controller("reference.controller", ControllerWiring::default())?;
    assert_eq!(installed.as_dict(), reference["installed"]);
    assert_eq!(
        installed.configuration().settings()?.version.as_deref(),
        Some("1")
    );
    let unknown = ControllerDescription::from_name("reference.controler").unwrap_err();
    assert!(
        unknown
            .to_string()
            .contains("did you mean 'reference.controller'?")
    );

    let directory = TemporaryDirectory::new()?;
    let path = directory.0.join("box.toml");
    fs::write(&path, reference["valid_toml"].as_str().unwrap())?;
    let mut wiring = ControllerWiring::default();
    wiring.drive_lines = Some(vec![DriveLine::from_dict(&json!(0))?]);
    wiring.readout_lines = Some(vec![ReadoutLine::from_dict(&json!(0))?]);
    wiring.detectors = Some(BTreeMap::from([(0, 1)]));
    wiring.peer_latency_cycles = Some(PeerLatency::ByController(BTreeMap::from([(1, 12)])));
    let loaded = controller(&path, wiring)?;
    assert_eq!(loaded.as_dict(), reference["wired"]);
    assert_eq!(loaded.configuration().settings()?.instruction_cycles, 3);
    assert_eq!(
        loaded
            .configuration()
            .drive_lines()
            .next()
            .unwrap()?
            .qudit(),
        Some(0)
    );
    assert_eq!(loaded.configuration().processors().count(), 1);

    let overrides = Map::from_iter([("instruction_cycles".into(), json!(5))]);
    let updated = loaded.with_overrides(overrides)?;
    assert_eq!(updated.configuration().settings()?.instruction_cycles, 5);
    assert_eq!(loaded.configuration().settings()?.instruction_cycles, 3);
    let unknown = loaded
        .with_overrides(Map::from_iter([("drive_line".into(), json!([0]))]))
        .unwrap_err();
    assert!(unknown.to_string().contains("did you mean 'drive_lines'?"));
    let invalid = loaded
        .with_overrides(Map::from_iter([("drive_lines".into(), json!([-1]))]))
        .unwrap_err();
    assert_eq!(invalid.problems()[0].problem.path, "drive_lines[0]");

    let system = QuantumSystem::from_dict(&json!({
        "name": "wired_lab",
        "qudits": [
            {"index": 0, "frequency_hz": 5.0e9, "t1_us": 0, "t2_star_us": 0},
            {"index": 1, "frequency_hz": 5.1e9, "t1_us": 0, "t2_star_us": 0},
        ],
        "control_system": {
            "controllers": [updated.as_dict(), {"drive_lines": [1]}],
            "links": {"fb": {"controllers": [0]}},
        },
    }))?;
    assert_eq!(
        system.controller_settings(0)?.unwrap().instruction_cycles,
        5
    );
    assert_eq!(
        system
            .control_configuration()
            .unwrap()
            .controller(0)
            .unwrap()
            .detectors(),
        BTreeMap::from([(0, 1)])
    );
    assert_eq!(system.target()?.carrier_ids(), [0, 1]);

    fs::write(&path, reference["edited_toml"].as_str().unwrap())?;
    let reread = ControllerDescription::load(&path)?;
    let settings = reread.configuration().settings()?;
    assert_eq!(
        json!({"version": settings.version, "instruction_cycles": settings.instruction_cycles}),
        reference["reread"],
    );
    assert_eq!(
        loaded.configuration().settings()?.version.as_deref(),
        Some("2")
    );
    Ok(())
}

#[test]
fn controller_description_errors_keep_their_file_and_field_locations()
-> Result<(), Box<dyn std::error::Error>> {
    let reference = fixture();
    let directory = TemporaryDirectory::new()?;
    let path = directory.0.join("box.toml");
    let missing = ControllerDescription::load(&path).unwrap_err();
    assert!(
        missing
            .to_string()
            .contains("no controller description file")
    );

    let crlf = reference["invalid_toml"]
        .as_str()
        .unwrap()
        .replace('\n', "\r\n");
    fs::write(&path, crlf)?;
    let error = ControllerDescription::load(&path).unwrap_err();
    let ControllerDescriptionError::Definition {
        file,
        syntax: false,
        problems,
    } = &error
    else {
        panic!("expected a located definition error: {error}");
    };
    assert_eq!(file.as_deref(), Some(fs::canonicalize(&path)?.as_path()));
    let expected = reference["diagnostics"].as_array().unwrap();
    assert_eq!(problems.len(), expected.len());
    for (actual, expected) in problems.iter().zip(expected) {
        assert_eq!(json!(actual.problem.path), expected["path"]);
        assert_eq!(json!(actual.line), expected["line"]);
        assert_eq!(json!(actual.problem.message), expected["message"]);
        if actual.problem.path == "drive_lines" {
            assert!(
                actual
                    .problem
                    .fix
                    .as_deref()
                    .unwrap()
                    .contains("ControllerWiring.drive_lines")
            );
        } else {
            assert_eq!(json!(actual.problem.fix), expected["fix"]);
        }
        assert_eq!(actual.column, None);
    }
    assert!(
        error
            .to_string()
            .starts_with("5 problems in the controller description:")
    );

    fs::write(
        &path,
        "model = \"lab.box\"\nversion = \"2\"\ninstruction_cycles = @\n",
    )?;
    let error = ControllerDescription::load(path).unwrap_err();
    assert!(matches!(
        &error,
        ControllerDescriptionError::Definition { syntax: true, .. }
    ));
    assert_eq!(error.problems()[0].line, Some(3));
    assert!(error.problems()[0].column.is_some());
    Ok(())
}
