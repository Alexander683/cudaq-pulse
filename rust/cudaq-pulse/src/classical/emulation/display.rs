// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::fmt::{self, Display};

use super::CallTrace;
use crate::{
    ClassicalFunction, ClassicalType, Error,
    formatting::{PythonFloat, PythonString, PythonTuple},
    wire::{Scalar, Value},
};

impl CallTrace {
    /// Display this call with the argument and result shapes of its declaration.
    ///
    /// The function signature distinguishes scalars, one-element lists and IQ
    /// points, which share representations in the decoded wire values.
    ///
    /// # Errors
    /// Returns an error if the recorded values do not match the function signature.
    pub fn display_with_signature<'a>(
        &'a self,
        function: &ClassicalFunction,
    ) -> Result<impl Display + 'a, Error> {
        Ok(TraceDisplay {
            trace: self,
            inputs: trace_values(&self.inputs, &function.args)?,
            answer: if self.answer.is_empty() {
                Vec::new()
            } else {
                trace_values(&self.answer, &function.results)?
            },
        })
    }
}

struct TraceDisplay<'a> {
    trace: &'a CallTrace,
    inputs: Vec<TraceValue<'a>>,
    answer: Vec<TraceValue<'a>>,
}

impl Display for TraceDisplay<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let trace = self.trace;
        write!(
            f,
            "CallTrace(function={}, submit_ns={}, latency_ns={}, budget_ns={}, in_time={}, inputs={}, answer=",
            PythonString(&trace.function),
            PythonFloat(trace.submit_ns),
            PythonFloat(trace.latency_ns),
            PythonFloat(trace.budget_ns),
            if trace.in_time { "True" } else { "False" },
            PythonTuple(&self.inputs),
        )?;
        match self.answer.as_slice() {
            [] => f.write_str("None")?,
            [answer] => answer.fmt(f)?,
            answers => PythonTuple(answers).fmt(f)?,
        }
        f.write_str(")")
    }
}

fn trace_values<'a>(
    values: &'a [Value],
    types: &[ClassicalType],
) -> Result<Vec<TraceValue<'a>>, Error> {
    const MISMATCH: Error = Error::InvalidWireInput("call trace values do not match the signature");
    if values.len() != types.len() {
        return Err(MISMATCH);
    }
    values
        .iter()
        .zip(types)
        .map(|(value, &kind)| TraceValue::from_wire(value, kind).ok_or(MISMATCH))
        .collect()
}

#[derive(Clone, Copy)]
enum Shape {
    Scalar,
    List,
    Iq,
}

struct TraceValue<'a> {
    value: &'a Value,
    shape: Shape,
}

impl<'a> TraceValue<'a> {
    fn from_wire(value: &'a Value, kind: ClassicalType) -> Option<Self> {
        let (actual_type, actual_length) = match value {
            Value::U8(values) => (Scalar::U8, values.len()),
            Value::I32(values) => (Scalar::I32, values.len()),
            Value::I64(values) => (Scalar::I64, values.len()),
            Value::F32(values) => (Scalar::F32, values.len()),
            Value::F64(values) => (Scalar::F64, values.len()),
        };
        let (expected_type, expected_length, shape) = match kind {
            ClassicalType::Bits(count)
            | ClassicalType::Levels(count)
            | ClassicalType::U8Array(count) => (Scalar::U8, count, Shape::List),
            ClassicalType::I32Array(count) => (Scalar::I32, count, Shape::List),
            ClassicalType::F32Array(count) => (Scalar::F32, count, Shape::List),
            ClassicalType::F64Array(count) => (Scalar::F64, count, Shape::List),
            ClassicalType::Iq(count) => (Scalar::F32, count.checked_mul(2)?, Shape::Iq),
            ClassicalType::U8 => (Scalar::U8, 1, Shape::Scalar),
            ClassicalType::I32 => (Scalar::I32, 1, Shape::Scalar),
            ClassicalType::I64 => (Scalar::I64, 1, Shape::Scalar),
            ClassicalType::F32 => (Scalar::F32, 1, Shape::Scalar),
            ClassicalType::F64 => (Scalar::F64, 1, Shape::Scalar),
        };
        (actual_type == expected_type && actual_length == expected_length)
            .then_some(Self { value, shape })
    }
}

impl Display for TraceValue<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.value {
            Value::U8(values) => write_values(f, self.shape, values.iter()),
            Value::I32(values) => write_values(f, self.shape, values.iter()),
            Value::I64(values) => write_values(f, self.shape, values.iter()),
            Value::F32(values) if matches!(self.shape, Shape::Iq) => {
                write_values(f, self.shape, values.chunks_exact(2).map(IqPoint))
            }
            Value::F32(values) => write_values(
                f,
                self.shape,
                values.iter().map(|&x| PythonFloat(f64::from(x))),
            ),
            Value::F64(values) => {
                write_values(f, self.shape, values.iter().copied().map(PythonFloat))
            }
        }
    }
}

fn write_values(
    f: &mut fmt::Formatter<'_>,
    shape: Shape,
    mut values: impl Iterator<Item = impl Display>,
) -> fmt::Result {
    if matches!(shape, Shape::Scalar) {
        return values.next().ok_or(fmt::Error)?.fmt(f);
    }
    f.write_str("[")?;
    for (index, value) in values.enumerate() {
        if index != 0 {
            f.write_str(", ")?;
        }
        value.fmt(f)?;
    }
    f.write_str("]")
}

struct IqPoint<'a>(&'a [f32]);

impl Display for IqPoint<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let real = f64::from(self.0[0]);
        let imaginary = f64::from(self.0[1]);
        let right = PythonFloat(imaginary).to_string();
        let right = right.strip_suffix(".0").unwrap_or(&right);
        if real == 0.0 && real.is_sign_positive() {
            return write!(f, "{right}j");
        }
        let left = PythonFloat(real).to_string();
        let left = left.strip_suffix(".0").unwrap_or(&left);
        let sign = if right.starts_with('-') { "" } else { "+" };
        write!(f, "({left}{sign}{right}j)")
    }
}
