// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Value, json};

use super::{UnrollError, array};
use crate::export::{ControllerEvent, ControllerProgram, LineRole};

pub(super) struct FlatLines {
    pub(super) rows: Vec<Value>,
    carriers: BTreeMap<usize, i64>,
    handles: BTreeMap<(usize, i64), usize>,
    sync_groups: BTreeMap<usize, Vec<usize>>,
}

impl FlatLines {
    pub(super) fn new(decoded: &ControllerProgram, program: &Value) -> Result<Self, UnrollError> {
        let wire = array(&program["lines"])?;
        if decoded.lines.len() != wire.len() {
            return Err(UnrollError::Invalid(
                "decoded lines differ from their document",
            ));
        }
        let shared = decoded
            .lines
            .iter()
            .any(|line| line.max_concurrent_tones.is_some());
        let mut played = BTreeSet::new();
        if shared {
            collect_played(&decoded.events, &mut played);
        }

        let mut lines = Self {
            rows: Vec::new(),
            carriers: BTreeMap::new(),
            handles: BTreeMap::new(),
            sync_groups: BTreeMap::new(),
        };
        for (line, wire) in decoded.lines.iter().zip(wire) {
            if line.role == LineRole::Coupling || wire.get("broadcast").is_some() {
                return Err(UnrollError::Unsupported("broadcast or coupling lines"));
            }
            let Some(&first) = line.qudits.first() else {
                return Err(UnrollError::Invalid("physical line has no carrier"));
            };
            if line.max_concurrent_tones.is_none() && line.qudits.len() != 1 {
                return Err(UnrollError::Invalid(
                    "unshared physical line has multiple carriers",
                ));
            }
            if lines.carriers.insert(line.line, first).is_some() {
                return Err(UnrollError::Invalid("physical line index is repeated"));
            }
            let mut qudits = line
                .qudits
                .iter()
                .copied()
                .enumerate()
                .filter(|&(_, qudit)| {
                    line.max_concurrent_tones.is_none() || played.contains(&(line.line, qudit))
                })
                .peekable();
            let fallback = qudits.peek().is_none().then_some((0, first));
            let mut group = Vec::new();
            for (position, qudit) in fallback.into_iter().chain(qudits) {
                let index = if shared { lines.rows.len() } else { line.line };
                let mut row = json!({
                    "line": index, "role": wire["role"], "qudit": qudit,
                });
                if let Some(tones) = line.max_concurrent_tones {
                    row["qudits"] = json!(line.qudits);
                    row["max_concurrent_tones"] = json!(tones);
                }
                if wire.get("native_frequencies_hz").is_some() {
                    let frequency =
                        line.native_frequencies_hz
                            .get(position)
                            .ok_or(UnrollError::Invalid(
                                "physical line is missing a native frequency",
                            ))?;
                    row["native_frequency_hz"] = json!(frequency);
                }
                if lines.handles.insert((line.line, qudit), index).is_some() {
                    return Err(UnrollError::Invalid("physical line repeats a carrier"));
                }
                group.push(index);
                lines.rows.push(row);
            }
            lines.sync_groups.insert(line.line, group);
        }
        Ok(lines)
    }

    pub(super) fn event(
        &self,
        line: usize,
        requested: Option<i64>,
    ) -> Result<(usize, i64), UnrollError> {
        let first = self
            .carriers
            .get(&line)
            .copied()
            .ok_or(UnrollError::Invalid("unknown event line"))?;
        let qudit = requested.unwrap_or(first);
        let handle = self
            .handles
            .get(&(line, qudit))
            .copied()
            .ok_or(UnrollError::Invalid(
                "event carrier has no handle on its physical line",
            ))?;
        Ok((handle, qudit))
    }

    pub(super) fn sync(&self, lines: &[usize]) -> Result<Vec<usize>, UnrollError> {
        let mut handles = Vec::new();
        for line in lines {
            handles.extend(
                self.sync_groups
                    .get(line)
                    .ok_or(UnrollError::Invalid("sync references an unknown line"))?,
            );
        }
        Ok(handles)
    }
}

fn collect_played(events: &[ControllerEvent], played: &mut BTreeSet<(usize, i64)>) {
    for event in events {
        if let Some(line) = event.line
            && let Some(&qudit) = event.qudits.first()
        {
            played.insert((line, qudit));
        }
        collect_played(&event.body, played);
    }
}
