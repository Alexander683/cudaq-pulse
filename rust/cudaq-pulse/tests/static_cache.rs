// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

#![cfg(feature = "macros")]

use std::{cell::RefCell, num::NonZeroUsize};

use cudaq_pulse::{
    Argument, CompileOptions, Param, Target,
    compiler::{CacheInfo, Static, StaticKernelCache},
    kernel,
};

#[kernel]
fn captured_sequence(duration: i64, amplitudes: [f64; 2]) {
    let mut control = drive_line(&qudit(0)?)?;
    for amplitude in amplitudes {
        drive(&mut control, square(duration, amplitude)?)?;
    }
    let runtime_gain = Param::<f64>::new(0, "runtime_gain");
    drive(&mut control, square(duration, runtime_gain.expr())?)?;
}

#[test]
fn static_cache_distinguishes_python_capture_changes_and_keeps_totals()
-> Result<(), Box<dyn std::error::Error>> {
    let target = Target::from_json(include_str!(
        "../../../tests/parity/targets/transmon_surface17.json"
    ))?;
    let oracle: serde_json::Value = serde_json::from_str(include_str!("builder_oracle.json"))?;
    let packed = RefCell::new(Vec::new());
    let mut cache = StaticKernelCache::new(
        &target,
        CompileOptions::default(),
        NonZeroUsize::new(2).unwrap(),
        |target, &(duration, amplitudes): &(i64, [u64; 2])| {
            let program = captured_sequence(target, duration, amplitudes.map(f64::from_bits))?;
            packed.borrow_mut().push(program.packed_words().to_vec());
            Ok(program)
        },
    );
    let initial = (40, [0.125_f64.to_bits(), 0.0_f64.to_bits()]);
    let signed_zero = (40, [0.125_f64.to_bits(), (-0.0_f64).to_bits()]);
    let changed = (48, [0.25_f64.to_bits(), (-0.0_f64).to_bits()]);
    for (duration, amplitudes) in [initial, signed_zero, initial, changed] {
        let compiled = cache.compile(Static::new((duration, amplitudes)))?;
        assert_eq!(compiled.parameters()[0].name.as_ref(), "runtime_gain");
        let schedule = compiled.lower(&[Argument::Float(0.0625)])?;
        assert_eq!(schedule.duration_cycles()?, duration * 3);
    }
    assert_eq!(
        cache.cache_info(),
        CacheInfo {
            size: 2,
            hits: 1,
            misses: 3,
            evictions: 1,
            capacity: 2,
        }
    );
    assert!(cache.compile(Static::new((0, initial.1))).is_err());
    let before_clear = cache.cache_info();
    assert_eq!((before_clear.misses, before_clear.evictions), (3, 1));

    cache.cache_clear();
    assert_eq!(
        cache.cache_info(),
        CacheInfo {
            size: 0,
            ..before_clear
        }
    );
    cache.compile(Static::new(signed_zero))?;
    assert_eq!(cache.cache_info().misses, 4);

    let keys = [
        "captured_sequence_initial",
        "captured_sequence_signed_zero",
        "captured_sequence_changed",
        "captured_sequence_signed_zero",
    ];
    let readings = packed.into_inner();
    assert_eq!(readings.len(), keys.len());
    for (key, actual) in keys.into_iter().zip(readings) {
        let expected = &oracle[key]["packed_words"];
        assert_eq!(&serde_json::to_value(actual)?, expected, "{key}");
    }
    Ok(())
}
