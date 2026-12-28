// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{
    collections::{BTreeMap, BTreeSet},
    fmt,
    sync::Arc,
};

use super::{Target, TargetError, invalid};
use crate::Error;

type ShortestMove = dyn Fn(&[Vec<f64>], &BTreeMap<i64, i64>, &BTreeMap<i64, i64>) -> Result<f64, Error>
    + Send
    + Sync;

#[derive(Clone)]
struct MoveRule(Arc<ShortestMove>);

impl fmt::Debug for MoveRule {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("MoveRule").finish_non_exhaustive()
    }
}

#[derive(Clone, Debug)]
pub(crate) struct MotionSettings {
    positions: Vec<Vec<f64>>,
    pub(crate) initial_sites: BTreeMap<i64, i64>,
    rules: BTreeMap<i64, MoveRule>,
}

impl MotionSettings {
    pub(crate) fn site_count(&self) -> usize {
        self.positions.len()
    }

    pub(crate) fn shortest_ns(
        &self,
        line: i64,
        at: &BTreeMap<i64, i64>,
        moving: &BTreeMap<i64, i64>,
    ) -> Option<Result<f64, Error>> {
        self.rules
            .get(&line)
            .map(|rule| (rule.0)(&self.positions, at, moving))
    }
}

impl Target {
    /// Specify the starting site of each movable carrier in an exported target.
    ///
    /// Targets built directly from a quantum system already know these sites.
    pub fn set_move_sites(
        &mut self,
        sites: impl IntoIterator<Item = (i64, i64)>,
    ) -> Result<(), TargetError> {
        let count = self.data.document["sites"].as_array().map_or(0, Vec::len);
        let mut occupied = BTreeSet::new();
        let mut placements = BTreeMap::new();
        for (qudit, site) in sites {
            if self.carrier_ids().binary_search(&qudit).is_err()
                || !usize::try_from(site).is_ok_and(|index| index < count)
            {
                return Err(invalid(format!(
                    "qudit {qudit} or site {site} is absent from the target"
                )));
            }
            if placements.insert(qudit, site).is_some() || !occupied.insert(site) {
                return Err(invalid(
                    "initial motion requires distinct carriers and sites",
                ));
            }
        }
        self.motion_settings()?.initial_sites = placements;
        Ok(())
    }

    /// Register a line's host-side timing rule.
    ///
    /// The rule receives site coordinates in micrometres, current carrier-to-site
    /// assignments and requested destinations. It returns the shortest move in
    /// nanoseconds or a controller limit error when the move cannot be made.
    pub fn set_move_rule(
        &mut self,
        line: Option<&str>,
        shortest_ns: impl Fn(
            &[Vec<f64>],
            &BTreeMap<i64, i64>,
            &BTreeMap<i64, i64>,
        ) -> Result<f64, Error>
        + Send
        + Sync
        + 'static,
    ) -> Result<(), TargetError> {
        let index = self.resolve_move_line(line).map_err(invalid)?;
        self.motion_settings()?
            .rules
            .insert(index, MoveRule(Arc::new(shortest_ns)));
        Ok(())
    }

    pub(crate) fn resolve_move_line(&self, name: Option<&str>) -> Result<i64, &'static str> {
        let Some(lines) = self.data.document["move_lines"].as_array() else {
            return Err("the target does not publish move lines");
        };
        let line = match (name, lines.as_slice()) {
            (_, []) => return Err("the target has no move line"),
            (None, [line]) => line,
            (None, _) => return Err("the target has several move lines; select one by name"),
            (Some(name), _) => lines
                .iter()
                .find(|line| line["name"].as_str() == Some(name))
                .ok_or("the target does not publish this named move line")?,
        };
        line["index"]
            .as_i64()
            .filter(|&index| index >= 0)
            .ok_or("the selected move line has an invalid index")
    }

    fn motion_settings(&mut self) -> Result<&mut MotionSettings, TargetError> {
        if self.motion.is_none() {
            let positions: Vec<Vec<f64>> =
                serde_json::from_value(self.data.document["sites"].clone())
                    .map_err(TargetError::Json)?;
            let dimensions = positions.first().map_or(0, Vec::len);
            if !matches!(dimensions, 2 | 3)
                || positions
                    .iter()
                    .any(|p| p.len() != dimensions || p.iter().any(|value| !value.is_finite()))
            {
                return Err(invalid(
                    "motion requires finite sites in two or three dimensions",
                ));
            }
            self.motion = Some(Arc::new(MotionSettings {
                positions,
                initial_sites: BTreeMap::new(),
                rules: BTreeMap::new(),
            }));
        }
        Ok(Arc::make_mut(
            self.motion.as_mut().expect("the motion settings exist"),
        ))
    }
}
