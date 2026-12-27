// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    BuildError, BuildResult, ClassicalAnswer, ClassicalFunction, Comparison, CompileOptions,
    NumericType, Target,
    classical::{
        emulation::{EmulationOptions, Transport, emulate},
        random_index,
    },
    compile,
    export::ExportOptions,
    kernel,
    simulation::{BranchCoverage, CpuProgramOptions, SimOptions, simulate},
    wire::Value,
};

#[kernel]
fn choose(source: &ClassicalFunction) -> BuildResult<()> {
    let carrier = qudit(0)?;
    let mut line = readout_line(&carrier)?;
    let mut call = submit_classical(source, &[])?;
    let reply = wait_classical(&mut call, None)?;
    let [ClassicalAnswer::Number(value)] = reply.answers.as_slice() else {
        return Err(BuildError::InvalidInput("expected an index"));
    };
    if compare_classical(Comparison::Equal, value.clone(), 1_i64, NumericType::I64)? {
        readout(&mut line, square(40, 0.05)?)?;
    }
    Ok(())
}

#[kernel]
fn send_and_wait(source: &ClassicalFunction) -> BuildResult<()> {
    let mut line = drive_line(&qudit(0)?)?;
    submit_classical(source, &[])?;
    let mut submitted = submit_classical(source, &[])?;
    let reply = wait_classical(&mut submitted, Some(80.0))?;
    let Some(in_time) = reply.in_time else {
        return Err(BuildError::InvalidInput("expected a timeout flag"));
    };
    if in_time {
        wait(&mut line, 40)?;
    }
    Ok(())
}

fn target() -> Target {
    Target::from_json(include_str!(
        "../../../tests/parity/targets/transmon_surface17.json"
    ))
    .unwrap()
}

fn answer(values: &[Value]) -> i64 {
    let [Value::I64(index)] = values else {
        panic!("expected one i64 wire field, got {values:?}");
    };
    index[0]
}

#[test]
fn controller_random_index_manifest_and_cpu_paths_match_python()
-> Result<(), Box<dyn std::error::Error>> {
    assert!(random_index(1).is_err());
    let target = target();
    let source = random_index(4)?;
    let kernel = choose(&target, &source)?;
    // Python's PackedIRBuilder.classical_function encodes this wire declaration.
    let python_declaration = [
        3_620,
        0,
        2_231_547_981,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        12,
        0,
        3,
        7_592_907_821_963_698_546,
        14_696_525_408_330_862,
    ];
    assert!(
        kernel
            .packed_words()
            .windows(python_declaration.len())
            .any(|words| words == python_declaration)
    );
    let program = compile(&kernel, &CompileOptions::default())?.lower(&[])?;
    let options = ExportOptions::new("transmon_surface17", &target);
    for bytes in [
        program.export_v1(&options, None)?,
        program.export_v2(&options)?,
        program.export_emulator(&options, None)?,
    ] {
        let document: serde_json::Value = serde_json::from_slice(&bytes)?;
        let entry = &document["manifest"]["functions"][0];
        assert_eq!(entry["name"], "random_index");
        assert_eq!(entry["random"], 4);
        assert_eq!(entry["dispatch_key"], 2_231_547_981_u32);
        assert_eq!(entry["argument_types"], serde_json::json!([]));
        assert_eq!(entry["result_types"], serde_json::json!(["i64"]));
        assert_eq!(entry["request_bytes"], 24);
        assert_eq!(entry["answer_bytes"], 32);
    }

    let options = SimOptions {
        program: CpuProgramOptions {
            modes: &[0],
            level_counts: &[2],
            ..Default::default()
        },
        seed: Some(29),
        ..Default::default()
    };
    let exact = simulate(&program, &options)?;
    let mut weights = [0.0; 4];
    for branch in &exact.branches {
        let [call] = branch.calls.as_slice() else {
            panic!("expected one random source call on the branch");
        };
        assert_eq!(call.function, "random_index");
        assert!(call.in_time && call.arguments.is_empty());
        let value = answer(&call.answer) as usize;
        weights[value] += branch.probability;
        assert_eq!(branch.levels.len(), 1);
        assert_eq!(branch.levels[0] >= 0, value == 1);
    }
    assert!(
        weights
            .into_iter()
            .all(|weight| (weight - 0.25).abs() < 1e-12)
    );
    for branches in [BranchCoverage::All, BranchCoverage::Sampled] {
        let options = SimOptions {
            branches,
            shots_count: Some(256),
            ..options
        };
        let sampled = simulate(&program, &options)?;
        let again = simulate(&program, &options)?;
        assert_eq!(sampled, again);
        let records = sampled.records.unwrap();
        assert_eq!(records.len(), 256);
        let measured = records.iter().filter(|row| row[0] >= 0).count();
        assert!((32..96).contains(&measured), "{measured}");
        if branches == BranchCoverage::All {
            assert_eq!(sampled.branches, exact.branches);
        }
    }
    Ok(())
}

#[test]
fn controller_random_index_emulates_send_only_and_timed_calls_locally()
-> Result<(), Box<dyn std::error::Error>> {
    let target = target();
    let mut source = random_index(4)?;
    source.name = "gate_index".into();
    source.nominal_ns = 20.0;
    source.maximum_ns = 20.0;
    let program = compile(
        &send_and_wait(&target, &source)?,
        &CompileOptions::default(),
    )?
    .lower(&[])?;
    let options = EmulationOptions {
        shots_count: 256,
        seed: Some(29),
        transport: Transport {
            fixed_ns: 1_000.0,
            ..Transport::default()
        },
        ..Default::default()
    };
    let run = emulate(&program, &options)?;
    let again = emulate(&program, &options)?;
    assert_eq!(run.calls, again.calls);
    let mut counts = [0; 4];
    for shot in &run.calls {
        assert_eq!(shot.len(), 2);
        assert_eq!(shot.iter().filter(|call| call.waited).count(), 1);
        for call in shot {
            assert_eq!(call.function, "gate_index");
            assert_eq!(call.latency_ns, 20.0);
            assert!(call.in_time && call.inputs.is_empty());
            counts[answer(&call.answer) as usize] += 1;
        }
    }
    assert!(counts.iter().all(|&count| count > 96), "{counts:?}");
    Ok(())
}
