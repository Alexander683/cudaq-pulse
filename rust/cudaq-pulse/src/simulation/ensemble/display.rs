// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::fmt;

use super::{BranchCoverage, Measurement, SimulationResult, SweepResult};
use crate::formatting::{PythonFloat, PythonGeneral, PythonTuple};

impl fmt::Display for BranchCoverage {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::All => "all",
            Self::Sampled => "sampled",
        })
    }
}

impl fmt::Display for Measurement {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "Measurement(readout={}, iteration={}, qudit={}, start_ns={}, end_ns={})",
            self.readout,
            PythonTuple(&self.iteration),
            self.qudit,
            PythonFloat(self.start_ns),
            PythonFloat(self.end_ns),
        )
    }
}

impl fmt::Display for SimulationResult {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let measurements = self.measurements.len();
        let branches = self.branches.len();
        write!(
            f,
            "<SimulationResult qudits {}, dims {}, {measurements} {}, {branches} {}, ",
            PythonTuple(&self.qudits),
            PythonTuple(&self.dims),
            if measurements == 1 {
                "measurement"
            } else {
                "measurements"
            },
            if branches == 1 { "branch" } else { "branches" },
        )?;
        match &self.records {
            Some(records) if records.len() == 1 => f.write_str("1 record")?,
            Some(records) => write!(f, "{} records", records.len())?,
            None => f.write_str("no records")?,
        }
        let [start, end] = self.times_ns;
        write!(f, ", {} to {} ns", PythonFloat(start), PythonFloat(end))?;
        if self.acceptance != 1.0 {
            write!(f, ", acceptance {}", PythonGeneral(self.acceptance))?;
        }
        f.write_str(">")
    }
}

impl fmt::Display for SweepResult {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let size = self.members.len();
        let (qudits, dims) = self.members.first().map_or((&[][..], &[][..]), |first| {
            (first.qudits.as_slice(), first.dims.as_slice())
        });
        write!(
            f,
            "<SweepResult of {size} {}, shape {}, qudits {}, dims {}>",
            if size == 1 { "member" } else { "members" },
            PythonTuple(&self.shape),
            PythonTuple(qudits),
            PythonTuple(dims),
        )
    }
}

#[cfg(test)]
mod tests {
    use std::{collections::BTreeMap, sync::Arc};

    use super::{Measurement, SimulationResult, SweepResult};
    use crate::simulation::{Complex64, DensityResult, ensemble::Branch};

    #[test]
    fn simulation_display_matches_python() {
        let root = Measurement {
            readout: 0,
            iteration: vec![],
            qudit: 7,
            start_ns: 1.0,
            end_ns: 4.0,
        };
        let repeated = Measurement {
            readout: 1,
            iteration: vec![2],
            qudit: 7,
            start_ns: 4.0,
            end_ns: 5.0,
        };
        let nested = Measurement {
            readout: 2,
            iteration: vec![3, 4],
            qudit: 7,
            start_ns: 5.0,
            end_ns: 9.0,
        };
        let density = DensityResult {
            dimension: 2,
            density: vec![
                Complex64::new(1.0, 0.0),
                Complex64::default(),
                Complex64::default(),
                Complex64::default(),
            ],
        };
        let branch = Branch {
            levels: vec![0],
            probability: 1.0,
            calls: vec![],
            values: BTreeMap::new(),
            true_levels: vec![0],
            state: Arc::new(density.clone()),
        };
        let exact = SimulationResult {
            density: density.clone(),
            dims: vec![2],
            qudits: vec![7],
            measurements: vec![root.clone()],
            branches: vec![branch.clone()],
            records: None,
            times_ns: [-0.0, 4.0],
            acceptance: 1.0,
            true_records: None,
            callback_iq: None,
            iq: None,
            coarse_step_warning: None,
        };
        let sampled = SimulationResult {
            measurements: vec![root.clone(), repeated.clone(), nested.clone()],
            branches: vec![branch.clone(), branch],
            records: Some(vec![vec![0, 0, 0]]),
            times_ns: [1.0, 9.0],
            acceptance: 0.333_333_333,
            ..exact.clone()
        };
        let tiny = SimulationResult {
            acceptance: 1.23e-8,
            records: Some(vec![vec![0], vec![0]]),
            ..exact.clone()
        };
        let edge = SimulationResult {
            acceptance: 0.000_099_999_999,
            ..exact.clone()
        };
        let near_one = SimulationResult {
            acceptance: 0.999_999_999,
            ..exact.clone()
        };
        let grid = SweepResult {
            shape: vec![1, 2],
            members: vec![exact.clone(), tiny.clone()],
        };
        let single = SweepResult {
            shape: vec![1],
            members: vec![exact.clone()],
        };
        let scalar = SweepResult {
            shape: vec![],
            members: vec![exact.clone()],
        };
        let actual = BTreeMap::from([
            ("Measurement at root", root.to_string()),
            ("Measurement in a retained loop", repeated.to_string()),
            ("Measurement in nested loops", nested.to_string()),
            ("Exact result", exact.to_string()),
            ("Sampled result", sampled.to_string()),
            ("Tiny acceptance", tiny.to_string()),
            ("Acceptance at notation boundary", edge.to_string()),
            ("Acceptance rounded to one", near_one.to_string()),
            ("Sweep with one member", single.to_string()),
            ("Scalar sweep", scalar.to_string()),
            ("Sweep with multiple axes", grid.to_string()),
        ]);
        let expected: BTreeMap<&str, String> = serde_json::from_str(include_str!(
            "../../../../../tests/parity/simulation_display.json"
        ))
        .unwrap();
        assert_eq!(
            actual.keys().collect::<Vec<_>>(),
            expected.keys().collect::<Vec<_>>()
        );
        for (case, observed) in actual {
            assert_eq!(observed, expected[case], "{case}");
        }
    }
}
