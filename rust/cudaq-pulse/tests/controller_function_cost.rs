// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::{
    BuildResult, ClassicalArgument, ClassicalFunction, ClassicalType, CompileOptions, Error,
    Scheduled, Target, compile,
    controller::{FunctionCost, LimitExceeded, OpClass, OpCounts, OpCycles, OperationObservations},
    kernel,
};
use serde_json::{Value, json};

fn fixture() -> Value {
    serde_json::from_str(include_str!(
        "../../../tests/parity/controller_function_cost.json"
    ))
    .unwrap()
}

fn profile(row: &Value) -> FunctionCost {
    let ops = row["ops"].as_object().unwrap().iter().fold(
        OpCounts::default(),
        |ops, (operation, count)| {
            ops.replace(
                OpClass::from_name(operation).unwrap(),
                count.as_u64().unwrap(),
            )
            .unwrap()
        },
    );
    FunctionCost {
        name: row["name"].as_str().unwrap().to_owned(),
        ops,
        size: row["size"].as_u64().unwrap(),
        local_count: row["local_count"].as_u64().unwrap(),
        loop_count: row["loop_count"].as_u64().unwrap(),
        helpers: serde_json::from_value(row["helpers"].clone()).unwrap(),
        violations: serde_json::from_value(row["violations"].clone()).unwrap(),
        iteration_count: row["iteration_count"].as_u64().unwrap(),
        unrolled_size: row["unrolled_size"].as_u64().unwrap(),
        uses: row["uses"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(operation, source)| {
                (
                    OpClass::from_name(operation).unwrap(),
                    source.as_str().unwrap().to_owned(),
                )
            })
            .collect(),
    }
}

fn scheduled(control: &Value) -> Scheduled {
    scheduled_with(control, "accumulate")
}

fn scheduled_with(control: &Value, second_name: &str) -> Scheduled {
    let mut target: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/targets/transmon_surface17.json"
    ))
    .unwrap();
    target["control_system"] = control.clone();
    let target = Target::from_json(target.to_string()).unwrap();

    #[kernel]
    fn two_calls(
        first_function: &ClassicalFunction,
        second_function: &ClassicalFunction,
    ) -> BuildResult<()> {
        let first_values = [5_i64.into()];
        let second_values = [6_i64.into()];
        let first_args = [ClassicalArgument::Numbers(&first_values)];
        let second_args = [ClassicalArgument::Numbers(&second_values)];
        let mut first = submit_classical(first_function, &first_args)?;
        let mut second = submit_classical(second_function, &second_args)?;
        wait_classical(&mut first, None)?;
        wait_classical(&mut second, None)?;
        let q = qudit(0)?;
        let mut line = drive_line(&q)?;
        let pulse = square(20, 0.1)?;
        drive(&mut line, pulse)
    }

    let declaration = |name: &str| {
        let mut function = ClassicalFunction::new(name, 240.0);
        function.args = vec![ClassicalType::I64];
        function.results = vec![ClassicalType::I64];
        function
    };
    let kernel = two_calls(
        &target,
        &declaration("accumulate"),
        &declaration(second_name),
    )
    .unwrap();
    compile(&kernel, &CompileOptions::default())
        .unwrap()
        .lower(&[])
        .unwrap()
}

#[test]
fn static_processor_feasibility_matches_python() {
    let reference = fixture();
    let profiles = [
        profile(&reference["cases"]["rolled"]["profile"]),
        profile(&reference["dynamic_profile"]),
    ];
    for (name, case) in reference["feasibility"].as_object().unwrap() {
        let program = scheduled_with(&case["control_system"], "dynamic");
        let usage = program.controller_usage_with_costs(&[], &profiles).unwrap();
        let processor = &usage.processors[0];
        let classes: Vec<_> = processor
            .unsupported_operations
            .iter()
            .map(|kind| kind.name())
            .collect();
        assert_eq!(json!(classes), case["unsupported"], "{name}");
        assert_eq!(
            processor.fixed_cost_only,
            case["fixed_cost_only"].as_bool().unwrap(),
            "{name}"
        );
        assert_eq!(
            processor.supports_loops(),
            case["loops"].as_bool().unwrap(),
            "{name}"
        );
        assert_eq!(
            json!(usage.processor_static_violations()),
            case["violations"],
            "{name}"
        );
        assert!(usage.limits_exceeded().unwrap().is_empty(), "{name}");
        assert!(
            program
                .controller_usage(&[])
                .unwrap()
                .processor_static_violations()
                .is_empty()
        );
    }
}

#[test]
fn mixed_controller_diagnostics_match_python_report_order() {
    let reference = fixture();
    let case = &reference["mixed_report"];
    let profiles = [
        profile(&reference["cases"]["rolled"]["profile"]),
        profile(&reference["dynamic_profile"]),
    ];
    let program = scheduled_with(&case["control_system"], "dynamic");
    let mut usage = program.controller_usage_with_costs(&[], &profiles).unwrap();
    let [link] = usage.links.as_mut_slice() else {
        panic!("expected one link for both calls");
    };
    link.slots = serde_json::from_value(case["slots"].clone()).unwrap();
    link.slot_bytes = serde_json::from_value(case["slot_bytes"].clone()).unwrap();

    assert_eq!(json!(usage.violations().unwrap()), case["violations"]);
    assert!(!usage.within_limits().unwrap());
    assert_limit_records(
        &usage.limits_exceeded().unwrap(),
        &case["exceeded"],
        "mixed report",
    );
}

#[test]
fn static_function_cost_matches_python_for_rolled_and_unrolled_processors() {
    let reference = fixture();
    let observed_path = OpCounts::default().replace(OpClass::Add, 1).unwrap();
    let observations = [OperationObservations {
        function: "accumulate",
        paths: &[observed_path],
    }];
    for (name, case) in reference["cases"].as_object().unwrap() {
        let input = profile(&case["profile"]);
        let program = scheduled(&case["control_system"]);
        let report = program
            .controller_usage_with_costs(&observations, std::slice::from_ref(&input))
            .unwrap();
        let [processor] = report.processors.as_slice() else {
            panic!("expected one assigned processor for {name}");
        };
        let [function] = processor.functions.as_slice() else {
            panic!("expected one function for {name}");
        };
        let usage = function.static_cost.as_ref().unwrap();
        let wanted = &case["cost"];
        assert_eq!(usage.cost, input);
        assert_eq!(
            usage.cost.total(),
            case["profile"]["total"].as_u64().unwrap() as u128
        );
        assert_eq!(
            usage.cost.runs_on_processor(),
            case["profile"]["runs_on_processor"].as_bool().unwrap()
        );
        assert_eq!(usage.op_count, wanted["op_count"].as_u64().unwrap());
        assert_eq!(usage.unrolled, wanted["unrolled"].as_bool().unwrap());
        assert_eq!(
            usage.state_bytes,
            wanted["state_bytes"].as_u64().unwrap() as u128
        );
        assert_eq!(
            usage.compute_cycles,
            wanted["compute_cycles"].as_u64().unwrap() as u128
        );
        assert_eq!(usage.compute_ns, wanted["compute_ns"].as_f64().unwrap());
        assert_eq!(function.static_slack_ns(), wanted["slack_ns"].as_f64());
        assert_eq!(function.observed.as_ref().unwrap().compute_cycles, 2);

        let prior = program.controller_usage(&observations).unwrap();
        let prior = &prior.processors[0].functions[0];
        assert_eq!(prior.observed, function.observed);
        assert!(prior.static_cost.is_none());
        assert!(prior.static_slack_ns().is_none());
    }
    let dynamic = profile(&reference["dynamic_profile"]);
    assert_eq!(
        dynamic.runs_on_processor(),
        reference["dynamic_profile"]["runs_on_processor"]
            .as_bool()
            .unwrap()
    );
    assert!(!dynamic.violations.is_empty());
}

#[test]
fn static_cost_rejects_ambiguous_names_and_inconsistent_loop_counts() {
    let reference = fixture();
    let case = &reference["cases"]["rolled"];
    let input = profile(&case["profile"]);
    let program = scheduled(&case["control_system"]);
    let duplicate = program.controller_usage_with_costs(&[], &[input.clone(), input.clone()]);
    assert!(matches!(
        duplicate,
        Err(Error::UnsupportedControllerReport(_))
    ));
    let mut invalid = input.clone();
    invalid.name = "unknown".to_owned();
    let unknown = program.controller_usage_with_costs(&[], &[invalid]);
    assert!(matches!(
        unknown,
        Err(Error::UnsupportedControllerReport(_))
    ));

    let mut invalid = input;
    invalid.iteration_count = 100;
    assert!(matches!(
        invalid.processor_cycles(&OpCycles::default(), true),
        Err(Error::UnsupportedControllerReport(_))
    ));
}

#[test]
fn numeric_static_processor_limits_match_python() {
    let reference = fixture();
    for (name, case) in reference["cases"].as_object().unwrap() {
        let program = scheduled(&case["control_system"]);
        let input = profile(&case["profile"]);
        let mut usage = program.controller_usage_with_costs(&[], &[input]).unwrap();
        let processor = &usage.processors[0];
        let limits = &case["static_limits"];
        assert_eq!(
            processor.static_limits.max_ops_per_function,
            limits["max_ops_per_function"].as_u64()
        );
        assert_eq!(
            processor.static_limits.max_ops_total,
            limits["max_ops_total"].as_u64()
        );
        assert_eq!(
            processor.static_limits.max_state_bytes_per_function,
            limits["max_state_bytes_per_function"].as_u64()
        );
        assert_eq!(
            processor.static_limits.max_state_bytes_total,
            limits["max_state_bytes_total"].as_u64()
        );
        let total = processor.static_cost().unwrap().unwrap();
        let wanted = &case["total_cost"];
        assert_eq!(
            total.op_count,
            u128::from(wanted["op_count"].as_u64().unwrap())
        );
        assert_eq!(
            total.state_bytes,
            u128::from(wanted["state_bytes"].as_u64().unwrap())
        );

        let exceeded = usage.processor_static_limits_exceeded().unwrap();
        assert_limit_records(&exceeded, &case["static_exceeded"], name);

        let processor = &mut usage.processors[0];
        let mut second = processor.functions[0].clone();
        processor.functions.push(second.clone());
        assert_eq!(processor.static_cost().unwrap(), Some(total));
        assert_eq!(usage.processor_static_limits_exceeded().unwrap(), exceeded);

        second.function = "without_summary".to_owned();
        second.static_cost = None;
        let processor = &mut usage.processors[0];
        processor.functions.push(second);
        assert!(processor.static_cost().unwrap().is_none());
        let partial = usage.processor_static_limits_exceeded().unwrap();
        let per_function: Vec<_> = exceeded
            .into_iter()
            .filter(|limit| limit.location == "accumulate")
            .collect();
        assert_eq!(partial, per_function);
    }
}

#[test]
fn combined_processor_limits_follow_python_report_order() {
    let reference = fixture();
    for (name, case) in reference["cases"].as_object().unwrap() {
        let program = scheduled(&case["control_system"]);
        let input = profile(&case["profile"]);
        let usage = program.controller_usage_with_costs(&[], &[input]).unwrap();
        let exceeded = usage.limits_exceeded().unwrap();
        assert_limit_records(&exceeded, &case["exceeded"], name);
    }
}

fn assert_limit_records(exceeded: &[LimitExceeded], expected: &Value, name: &str) {
    let expected = expected.as_array().unwrap();
    assert_eq!(exceeded.len(), expected.len(), "{name}");
    for (limit, expected) in exceeded.iter().zip(expected) {
        assert_eq!(limit.location, expected["where"].as_str().unwrap());
        assert_eq!(limit.limit, expected["limit"].as_str().unwrap());
        assert_eq!(limit.value, expected["value"].as_f64().unwrap());
        assert_eq!(limit.most, expected["most"].as_f64().unwrap());
        assert_eq!(limit.unit, expected["unit"].as_str().unwrap());
        assert_eq!(limit.over(), expected["over"].as_f64().unwrap());
    }
}
