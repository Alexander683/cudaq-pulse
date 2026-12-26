// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::fmt::{self, Write};

use serde_json::Number;

/// An f64 printed with Python's decimal digits and exponent notation.
pub(crate) struct PythonFloat(pub f64);

impl fmt::Display for PythonFloat {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mut text = String::new();
        write_python_float(self.0, &mut text);
        f.write_str(&text)
    }
}

pub(crate) fn write_python_float(value: f64, out: &mut String) {
    if value.is_nan() {
        out.push_str("nan");
        return;
    }
    if value.is_sign_negative() {
        out.push('-');
    }
    if value.is_infinite() {
        out.push_str("inf");
        return;
    }
    // Use the JSON formatter's shortest, round-to-even digits. The standard
    // Rust float formatter resolves some decimal ties away from zero.
    let number = Number::from_f64(value.abs()).expect("finite float");
    let text = number.as_str();
    let (mantissa, exponent) = text.split_once('e').map_or((text, 0), |(mantissa, exp)| {
        (mantissa, exp.parse::<i32>().expect("JSON exponent"))
    });
    let point = mantissa.find('.').unwrap_or(mantissa.len());
    let digits = mantissa.replace('.', "");
    let Some(start) = digits.find(|digit| digit != '0') else {
        out.push_str("0.0");
        return;
    };
    let digits = digits[start..].trim_end_matches('0');
    let exponent = exponent + point as i32 - start as i32 - 1;
    if !(-4..16).contains(&exponent) {
        let (first, rest) = digits.split_at(1);
        out.push_str(first);
        if !rest.is_empty() {
            out.push('.');
            out.push_str(rest);
        }
        write!(out, "e{exponent:+03}").expect("writing to a String");
        return;
    }

    if exponent < 0 {
        out.push_str("0.");
        out.extend(std::iter::repeat_n('0', (-1 - exponent) as usize));
        out.push_str(digits);
    } else {
        let point = exponent as usize + 1;
        if point >= digits.len() {
            out.push_str(digits);
            out.extend(std::iter::repeat_n('0', point - digits.len()));
            out.push_str(".0");
        } else {
            let (integer, fraction) = digits.split_at(point);
            out.push_str(integer);
            out.push('.');
            out.push_str(fraction);
        }
    }
}
