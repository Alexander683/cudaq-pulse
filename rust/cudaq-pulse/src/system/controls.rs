// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use serde::Deserialize;
use serde_json::Value;

use super::{QuantumSystem, SystemError};
use crate::classical::{Link, LinkError};
use crate::controller::{
    ControllerSettings, CouplingLine, DriveLine, LineError, Processor, ProcessorError, ReadoutLine,
    UpdateBus, UpdateBusError,
};

/// The loaded control configuration and its controller and link order.
#[derive(Clone, Copy)]
#[doc = include_str!("../python_links/system/ControlSystem.md")]
pub struct ControlSystem<'a> {
    record: &'a Value,
    link_order: &'a [String],
}

/// One controller's loaded settings and physical line configuration.
#[derive(Clone, Copy, Debug)]
pub struct ControllerConfiguration<'a> {
    record: &'a Value,
}

impl QuantumSystem {
    /// Look up the control-system configuration as typed views.
    pub fn control_configuration(&self) -> Option<ControlSystem<'_>> {
        Some(ControlSystem {
            record: self.control_system()?,
            link_order: &self.link_order,
        })
    }
}

impl<'a> ControlSystem<'a> {
    /// Controller configurations in program controller order.
    #[doc = include_str!("../python_links/system/ControlSystem/controllers.md")]
    pub fn controllers(&self) -> impl Iterator<Item = ControllerConfiguration<'a>> {
        records(self.record, "controllers").map(|record| ControllerConfiguration { record })
    }

    /// Look up one controller by its zero-based index.
    pub fn controller(&self, index: usize) -> Option<ControllerConfiguration<'a>> {
        Some(ControllerConfiguration {
            record: self.record["controllers"].get(index)?,
        })
    }

    /// The configured classical links, in the order that assigns their link IDs.
    #[doc = include_str!("../python_links/system/ControlSystem/links.md")]
    pub fn links(&self) -> impl Iterator<Item = Result<(&'a str, Link), LinkError>> {
        self.link_order.iter().filter_map(move |name| {
            let record = self.record["links"].get(name)?;
            Some(Link::from_dict(record).map(|link| (name.as_str(), link)))
        })
    }

    /// Look up a classical service link by name.
    pub fn link(&self, name: &str) -> Result<Option<Link>, LinkError> {
        self.record["links"]
            .get(name)
            .map(Link::from_dict)
            .transpose()
    }

    /// Resolve a configured link name to its program link index.
    pub fn link_index(&self, name: &str) -> Option<u32> {
        let index = self.link_order.iter().position(|link| link == name)?;
        u32::try_from(index).ok()
    }

    /// Maximum simultaneously driven lines, if the system imposes a limit.
    #[doc = include_str!("../python_links/system/ControlSystem/max_concurrent_drives.md")]
    pub fn max_concurrent_drives(&self) -> Option<u64> {
        self.record["max_concurrent_drives"].as_u64()
    }

    /// Maximum simultaneous readout lines, if the system imposes a limit.
    #[doc = include_str!("../python_links/system/ControlSystem/max_concurrent_readouts.md")]
    pub fn max_concurrent_readouts(&self) -> Option<u64> {
        self.record["max_concurrent_readouts"].as_u64()
    }

    /// Extra program cycles between lines on the same scheduling lane.
    #[doc = include_str!("../python_links/system/ControlSystem/line_switch_penalty_cycles.md")]
    pub fn line_switch_penalty_cycles(&self) -> u64 {
        self.record["line_switch_penalty_cycles"]
            .as_u64()
            .unwrap_or(0)
    }

    /// Shared reference clock in gigahertz, if configured.
    #[doc = include_str!("../python_links/system/ControlSystem/reference_clock_ghz.md")]
    pub fn reference_clock_ghz(&self) -> Option<f64> {
        self.record["reference_clock_ghz"].as_f64()
    }
}

impl ControllerConfiguration<'_> {
    /// Load scalar settings and their defaults for this controller.
    pub fn settings(&self) -> Result<ControllerSettings, SystemError> {
        ControllerSettings::deserialize(self.record).map_err(SystemError::Json)
    }

    /// Explicit drive-line records in declaration order.
    #[doc = include_str!("../python_links/system/ControllerConfiguration/drive_lines.md")]
    pub fn drive_lines(&self) -> impl Iterator<Item = Result<DriveLine, LineError>> + '_ {
        records(self.record, "drive_lines").map(DriveLine::from_dict)
    }

    /// Explicit readout-line records in declaration order.
    #[doc = include_str!("../python_links/system/ControllerConfiguration/readout_lines.md")]
    pub fn readout_lines(&self) -> impl Iterator<Item = Result<ReadoutLine, LineError>> + '_ {
        records(self.record, "readout_lines").map(ReadoutLine::from_dict)
    }

    /// Explicit coupling outputs in controller declaration order.
    #[doc = include_str!("../python_links/system/ControllerConfiguration/coupling_lines.md")]
    pub fn coupling_lines(&self) -> impl Iterator<Item = Result<CouplingLine, LineError>> + '_ {
        records(self.record, "coupling_lines").map(CouplingLine::from_dict)
    }

    /// The controller's shared update buses in declaration order.
    #[doc = include_str!("../python_links/system/ControllerConfiguration/update_buses.md")]
    pub fn update_buses(&self) -> impl Iterator<Item = Result<UpdateBus, UpdateBusError>> + '_ {
        records(self.record, "update_buses").map(UpdateBus::from_record)
    }

    /// Classical processors in controller declaration order.
    #[doc = include_str!("../python_links/system/ControllerConfiguration/processors.md")]
    pub fn processors(&self) -> impl Iterator<Item = Result<Processor, ProcessorError>> + '_ {
        records(self.record, "processors").map(Processor::from_dict)
    }
}

fn records<'a>(record: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    record[key].as_array().into_iter().flatten()
}
