// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::collections::BTreeMap;

use cudaq_pulse::{
    BuildResult, ClassicalAnswer, ClassicalArgument, ClassicalFunction, ClassicalType,
    CompileOptions, Schedule, Target, compile,
    controller::{FunctionCost, OpClass, OpCounts},
    kernel,
};
use serde_json::{Value, json};

#[test]
fn per_controller_processor_placement_matches_python() {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/controller_usage_placement.json"
    ))
    .unwrap();

    #[kernel(helper)]
    fn decode_rounds() -> BuildResult<()> {
        let mut decode = ClassicalFunction::new("_decode", 200.0);
        decode.args = vec![ClassicalType::Bits(1)];
        decode.results = vec![ClassicalType::F64];
        let a = qudit(0)?;
        let b = qudit(2)?;
        let mut left_drive = drive_line(&a)?;
        let mut right_drive = drive_line(&b)?;
        let mut left_readout = readout_line(&a)?;
        let mut right_readout = readout_line(&b)?;
        let probe = square(40, 0.1)?;
        let left = readout(&mut left_readout, probe)?;
        let right = readout(&mut right_readout, probe)?;

        let mut call = submit_classical(&decode, &[ClassicalArgument::Measurements(&[left])])?;
        let answer = wait_classical(&mut call, None)?;
        let [ClassicalAnswer::Number(amplitude)] = answer.answers.as_slice() else {
            unreachable!("decoder returns one amplitude");
        };
        drive(&mut left_drive, square(8, amplitude.clone())?)?;

        let mut call = submit_classical(&decode, &[ClassicalArgument::Measurements(&[right])])?;
        let answer = wait_classical(&mut call, None)?;
        let [ClassicalAnswer::Number(amplitude)] = answer.answers.as_slice() else {
            unreachable!("decoder returns one amplitude");
        };
        drive(&mut right_drive, square(8, amplitude.clone())?)
    }

    #[kernel]
    fn resolved() -> BuildResult<()> {
        inline(decode_rounds())
    }

    #[kernel]
    fn unresolved() -> BuildResult<()> {
        inline(decode_rounds())?;
        let mut unread = ClassicalFunction::new("unread", 40.0);
        unread.args = vec![ClassicalType::F64];
        unread.results = vec![ClassicalType::F64];
        let value = [0.1.into()];
        let mut call = submit_classical(&unread, &[ClassicalArgument::Numbers(&value)])?;
        wait_classical(&mut call, None)?;
        Ok(())
    }

    #[kernel]
    fn single() -> BuildResult<()> {
        let mut decode = ClassicalFunction::new("_decode", 200.0);
        decode.args = vec![ClassicalType::Bits(1)];
        decode.results = vec![ClassicalType::F64];
        let q = qudit(0)?;
        let mut input = readout_line(&q)?;
        let mut output = drive_line(&q)?;
        let bit = readout(&mut input, square(40, 0.1)?)?;
        let mut call = submit_classical(&decode, &[ClassicalArgument::Measurements(&[bit])])?;
        let answer = wait_classical(&mut call, None)?;
        let [ClassicalAnswer::Number(amplitude)] = answer.answers.as_slice() else {
            unreachable!("decoder returns one amplitude");
        };
        drive(&mut output, square(8, amplitude.clone())?)
    }

    let unread = FunctionCost {
        name: "unread".to_owned(),
        ops: OpCounts::default(),
        size: 0,
        local_count: 0,
        loop_count: 0,
        helpers: Vec::new(),
        violations: Vec::new(),
        iteration_count: 0,
        unrolled_size: 0,
        uses: BTreeMap::new(),
    };
    let decode = FunctionCost {
        name: "_decode".to_owned(),
        ops: OpCounts::default()
            .replace(OpClass::Load, 1)
            .unwrap()
            .replace(OpClass::Branch, 1)
            .unwrap(),
        size: 2,
        unrolled_size: 2,
        ..unread.clone()
    };

    for (name, case) in fixture["cases"].as_object().unwrap() {
        let mut document = fixture["target"].clone();
        if name == "off_board" {
            for controller in document["control_system"]["controllers"]
                .as_array_mut()
                .unwrap()
            {
                controller["limits"]
                    .as_object_mut()
                    .unwrap()
                    .remove("processors");
            }
        }
        let target = Target::from_json(document.to_string()).unwrap();
        let (kernel, costs) = match name.as_str() {
            "zero_calls_on_second" => (single(&target).unwrap(), vec![decode.clone()]),
            "resolved" => (resolved(&target).unwrap(), vec![decode.clone()]),
            _ => (
                unresolved(&target).unwrap(),
                vec![decode.clone(), unread.clone()],
            ),
        };
        let compiled = compile(
            &kernel,
            &CompileOptions {
                schedule: Schedule::Asap,
                ..Default::default()
            },
        )
        .unwrap();
        let usage = compiled
            .lower(&[])
            .unwrap()
            .controller_usage_with_costs(&[], &costs)
            .unwrap();
        let processors: Vec<_> = usage
            .processors
            .iter()
            .map(|row| {
                let functions: BTreeMap<_, _> = row
                    .functions
                    .iter()
                    .map(|function| (&function.function, function.calls_per_shot))
                    .collect();
                let total = row.static_cost().unwrap().unwrap();
                json!({
                    "controller": row.controller,
                    "processor": row.processor,
                    "calls": row.calls_per_shot().unwrap(),
                    "bytes": row.bytes_per_shot().unwrap(),
                    "peak": row.peak_concurrent_calls,
                    "ops": total.op_count,
                    "state": total.state_bytes,
                    "functions": functions,
                })
            })
            .collect();
        let off_board: Vec<_> = usage.off_board.iter().map(|row| &row.function).collect();
        let links: Vec<_> = usage.links.iter().map(|row| {
            json!({"controller": row.controller, "calls": row.calls_per_shot, "bytes": row.bytes_per_shot})
        }).collect();
        let controllers: Vec<_> = usage.controllers().map(|row| {
            json!({"controller": row.controller, "model": row.model, "processors": row.processors.len()})
        }).collect();
        assert_eq!(json!(processors), case["processors"], "{name}");
        assert_eq!(json!(off_board), case["off_board"], "{name}");
        assert_eq!(json!(links), case["links"], "{name}");
        assert_eq!(json!(controllers), case["controllers"], "{name}");
        assert_eq!(
            json!(usage.within_limits().unwrap()),
            case["within_limits"],
            "{name}"
        );
    }
}
