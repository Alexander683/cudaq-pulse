// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::fmt;

use super::{LoopTiming, ReservedAnswer, Segment, Timing, TimingBreak};
use crate::{
    Scheduled,
    formatting::{PythonOption, PythonString, PythonTuple},
};

impl fmt::Display for Timing {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.breaks.len() {
            0 => f.write_str("<Timing exact>"),
            1 => f.write_str("<Timing elastic: 1 break>"),
            count => write!(f, "<Timing elastic: {count} breaks>"),
        }
    }
}

struct CycleRange(i64, Option<i64>);

impl fmt::Display for CycleRange {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "({}, {})", self.0, PythonOption(self.1))
    }
}

struct LocatedBreak<'a> {
    point: &'a TimingBreak,
    file: Option<&'static str>,
    line: Option<u32>,
}

impl fmt::Display for LocatedBreak<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.point.format_break(f, self.file, self.line)
    }
}

impl TimingBreak {
    /// Format the break with its kernel source location, if the schedule retained it.
    pub fn display_in(&self, program: &Scheduled) -> impl fmt::Display + '_ {
        LocatedBreak {
            point: self,
            file: self.source_file(program),
            line: self.source_line(program),
        }
    }

    fn format_break(
        &self,
        f: &mut fmt::Formatter<'_>,
        file: Option<&str>,
        line: Option<u32>,
    ) -> fmt::Result {
        let bounds = self
            .bounds_cycles()
            .map(|(low, high)| CycleRange(low, high));
        let (low, high) = self.shift_cycles();
        write!(
            f,
            "TimingBreak(cause={}, source_file={}, source_line={}, function={}, \
             wait_line={}, bounds_cycles={}, shift_cycles={}, held_lines={}, free_lines={}, \
             trips={}, first_cycles={})",
            PythonString(&self.cause),
            PythonOption(file.map(PythonString)),
            line.unwrap_or(0),
            PythonString(&self.function),
            PythonOption(self.wait_line()),
            PythonOption(bounds),
            CycleRange(low, high),
            PythonTuple(&self.held_lines),
            PythonTuple(&self.free_lines),
            self.trips,
            self.first_start_cycles.unwrap_or(0),
        )
    }
}

impl fmt::Display for TimingBreak {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.format_break(f, None, None)
    }
}

impl fmt::Display for LoopTiming {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "LoopTiming(source_file={}, source_line={}, trips={}, period_cycles={}, held_cycles={})",
            PythonOption(self.source_file.as_deref().map(PythonString)),
            self.source_line.unwrap_or(0),
            self.trips.unwrap_or(-1),
            PythonOption(self.period_cycles),
            self.held_cycles,
        )
    }
}

impl fmt::Display for ReservedAnswer {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "ReservedAnswer(function={}, calls={}, cycles={})",
            PythonString(&self.function),
            self.calls,
            self.cycles,
        )
    }
}

impl fmt::Display for Segment {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "Segment(index={}, opened_by={}, line={}, start_cycles={}, min_shift_cycles={}, \
             max_shift_cycles={})",
            self.index,
            PythonString(&self.opened_by),
            self.line_or_link.unwrap_or(-1),
            self.start_cycles,
            self.min_shift_cycles,
            PythonOption(self.max_shift_cycles),
        )
    }
}
