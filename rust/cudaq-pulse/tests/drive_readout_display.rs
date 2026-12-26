// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::system::QuantumSystem;
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct Case {
    case: String,
    system: Value,
    drive: String,
    readout: String,
}

#[test]
fn drive_and_readout_display_match_python() {
    let cases: Vec<Case> = serde_json::from_str(include_str!(
        "../../../tests/parity/drive_readout_display.json"
    ))
    .unwrap();
    for case in cases {
        let system = QuantumSystem::from_dict(&case.system)
            .unwrap_or_else(|error| panic!("{}: {error}", case.case));
        let qudit = system.qudit(0).unwrap();
        assert_eq!(
            qudit.drive.as_ref().unwrap().to_string(),
            case.drive,
            "{}",
            case.case
        );
        assert_eq!(
            qudit.readout.as_ref().unwrap().to_string(),
            case.readout,
            "{}",
            case.case
        );
    }
}
