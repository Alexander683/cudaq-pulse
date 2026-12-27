// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::system::{
    LatticeTopology, QuantumSystem, atom_array, cat_chain, transmon_lattice,
};
use serde_json::Value;

#[test]
fn parameterized_system_factories_match_python() {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/parameterized_system_factories.json"
    ))
    .unwrap();
    for system in [
        transmon_lattice(1, LatticeTopology::Linear),
        transmon_lattice(5, LatticeTopology::Linear),
        transmon_lattice(5, LatticeTopology::Ring),
        transmon_lattice(7, LatticeTopology::Grid),
        atom_array(5, false),
        atom_array(7, true),
        cat_chain(1),
        cat_chain(3),
    ] {
        let system = system.unwrap();
        let name = system.name();
        let reference = QuantumSystem::from_dict(&expected["systems"][name])
            .unwrap_or_else(|error| panic!("Python {name}: {error}"));
        assert_eq!(system.as_dict(), reference.as_dict(), "{name}");
        let named = QuantumSystem::from_spec(name).unwrap();
        assert_eq!(named.layout(), reference.layout(), "{name}");
        assert_eq!(named.qudit_freq(), reference.qudit_freq(), "{name}");
        assert_eq!(named.sites(), reference.sites(), "{name}");
        assert_eq!(named.couplings(), reference.couplings(), "{name}");
        assert_eq!(
            system.target().unwrap().carrier_ids(),
            reference.layout(),
            "{name}"
        );
    }
    for (name, system) in [
        (
            "empty_lattice",
            transmon_lattice(0, LatticeTopology::Linear),
        ),
        ("short_ring", transmon_lattice(2, LatticeTopology::Ring)),
        ("empty_array", atom_array(0, false)),
        ("empty_chain", cat_chain(0)),
    ] {
        let error = system.err().unwrap();
        assert_eq!(
            error.problems()[0].message,
            expected["errors"][name],
            "{name}"
        );
    }
}
