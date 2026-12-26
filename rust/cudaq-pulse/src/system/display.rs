// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::fmt::{self, Display};

use serde_json::Value;

use super::{DispersiveReadout, Drive, Frequency};
use crate::formatting::PythonFloat;

impl Display for Drive {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let kind = if self.microwave {
            "MicrowaveDrive"
        } else {
            "Drive"
        };
        write!(f, "{kind}(")?;
        if let Some(scale) = self.amplitude_scale_rad_per_ns {
            write!(f, "amplitude_scale_rad_per_ns={}", PythonFloat(scale))?;
        }
        f.write_str(")")
    }
}

impl Display for DispersiveReadout {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("DispersiveReadout(")?;
        let mut separator = "";
        if let Some(frequency) = self
            .frequency
            .filter(|value| *value != Frequency::OwnCarrier)
        {
            write!(f, "frequency_hz={frequency}")?;
            separator = ", ";
        }
        let fields = self.fields();
        for name in [
            "dispersive_shift_hz",
            "linewidth_hz",
            "efficiency",
            "confusion",
            "depletion_ns",
            "phase_rad",
            "delay_ns",
            "loss_db",
            "amplifiers",
            "photons_at_unit_amplitude",
        ] {
            let Some(value) = fields.get(name).filter(|value| !value.is_null()) else {
                continue;
            };
            write!(f, "{separator}{name}=")?;
            match name {
                "confusion" => write_tuple(f, value, |f, row| write_tuple(f, row, write_number))?,
                "amplifiers" => write_tuple(f, value, write_amplifier)?,
                _ => write_number(f, value)?,
            }
            separator = ", ";
        }
        f.write_str(")")
    }
}

fn write_tuple(
    f: &mut fmt::Formatter<'_>,
    value: &Value,
    write_element: impl Fn(&mut fmt::Formatter<'_>, &Value) -> fmt::Result,
) -> fmt::Result {
    let values = value.as_array().ok_or(fmt::Error)?;
    f.write_str("(")?;
    for (index, element) in values.iter().enumerate() {
        if index != 0 {
            f.write_str(", ")?;
        }
        write_element(f, element)?;
    }
    if values.len() == 1 {
        f.write_str(",")?;
    }
    f.write_str(")")
}

fn write_amplifier(f: &mut fmt::Formatter<'_>, stage: &Value) -> fmt::Result {
    f.write_str("Amplifier(gain_db=")?;
    write_number(f, &stage["gain_db"])?;
    f.write_str(", noise_temperature_k=")?;
    write_number(f, &stage["noise_temperature_k"])?;
    f.write_str(")")
}

fn write_number(f: &mut fmt::Formatter<'_>, value: &Value) -> fmt::Result {
    let number = value.as_number().ok_or(fmt::Error)?;
    if number.is_f64() {
        write!(f, "{}", PythonFloat(number.as_f64().ok_or(fmt::Error)?))
    } else if number.as_str() == "-0" {
        f.write_str("0")
    } else {
        f.write_str(number.as_str())
    }
}
