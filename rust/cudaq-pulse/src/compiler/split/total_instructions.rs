// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use num_bigint::BigUint;
use serde::Deserialize;
use serde_json::Value;

use crate::{
    Error, Scheduled,
    export::{EventKind, ExportOptions},
};

pub(super) fn configured(limits: &Value) -> bool {
    !limits["max_instructions"].is_null()
}

pub(super) fn violation(scheduled: &Scheduled) -> Result<Option<String>, Error> {
    let target = scheduled.target();
    let mut controllers = super::controller_limits(target.export_control_system()).peekable();
    let Some(limits) = controllers.next() else {
        return Ok(None);
    };
    if controllers.peek().is_some() {
        if configured(limits) || controllers.any(configured) {
            return Err(Error::UnsupportedControllerReport(
                "checking max_instructions on several controllers requires per-controller event counts",
            ));
        }
        return Ok(None);
    }
    if !configured(limits) {
        return Ok(None);
    }
    let most = limits["max_instructions"]
        .as_number()
        .and_then(|number| number.as_str().parse::<BigUint>().ok())
        .filter(|count| *count != BigUint::ZERO)
        .ok_or(Error::UnsupportedControllerReport(
            "Controller.max_instructions must be a positive integer",
        ))?;
    let runs_loops = limits["supports"]
        .as_array()
        .is_none_or(|kinds| kinds.iter().any(|kind| kind.as_str() == Some("loop")));
    // Count the compact event walk without applying the separate restrictions
    // that the target places on exporting controller programs.
    let options = ExportOptions {
        target: None,
        ..ExportOptions::new("", target)
    };
    let bytes = scheduled.export_v2(&options)?;
    let program: Program = serde_json::from_slice(&bytes)
        .map_err(|_| Error::InvalidExport("could not read the controller's instruction counts"))?;
    let (total, held) = counts(&program.events, true);
    if runs_loops {
        return Ok((BigUint::from(held) > most).then(|| {
            format!(
                "{held} instructions, a rolled loop's body counted once; the controller holds at most {most}"
            )
        }));
    }
    if total <= most {
        return Ok(None);
    }
    let mut message = format!("{total} instructions; the controller holds at most {most}");
    let loops: Vec<_> = program
        .events
        .iter()
        .filter(|event| event.kind == EventKind::Loop && event.trips > 1)
        .map(|event| {
            let trips = event.trips;
            let start = event
                .body
                .iter()
                .filter_map(|item| item.start_cycles)
                .min()
                .unwrap_or(0);
            let extra = counts(&event.body, false).0 * (trips - 1);
            format!("the loop of {trips} iterations from cycle {start} holds {extra} more")
        })
        .collect();
    if !loops.is_empty() {
        message.push_str(". It does not support 'loop', so rolled loops are unrolled for it: ");
        message.push_str(&loops.join("; "));
    }
    Ok(Some(message))
}

#[derive(Deserialize)]
struct Program {
    events: Vec<Event>,
}

#[derive(Deserialize)]
struct Event {
    kind: EventKind,
    start_cycles: Option<i64>,
    #[serde(default)]
    iteration: Vec<Option<i64>>,
    #[serde(default)]
    first_iteration: u64,
    #[serde(default)]
    trips: u64,
    #[serde(default)]
    body: Vec<Self>,
}

fn counts(events: &[Event], first: bool) -> (BigUint, usize) {
    let mut total = BigUint::ZERO;
    let mut held = 0;
    for event in events {
        let first = first && event.iteration.iter().flatten().all(|&index| index == 0);
        if event.kind == EventKind::Loop {
            let (body_total, body_held) = counts(&event.body, first && event.first_iteration == 0);
            total += body_total * event.trips;
            held += body_held;
        } else {
            total += 1u8;
            held += usize::from(first);
        }
    }
    (total, held)
}
