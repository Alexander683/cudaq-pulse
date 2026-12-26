// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{
    alloc::{GlobalAlloc, Layout, System},
    env, fs,
    sync::atomic::{AtomicUsize, Ordering::Relaxed},
};

use cudaq_pulse_bench::{CompilationCase, PreparedCompilation};
use cudaq_pulse_sys::ffi_metrics;
use serde_json::json;

static ALLOCATIONS: AtomicUsize = AtomicUsize::new(0);
const REPETITIONS: usize = 5;

struct CountingAllocator;

// SAFETY: Each operation forwards the unchanged allocation request to System.
unsafe impl GlobalAlloc for CountingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCATIONS.fetch_add(1, Relaxed);
        // SAFETY: The allocator caller supplies a valid layout.
        unsafe { System.alloc(layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        ALLOCATIONS.fetch_add(1, Relaxed);
        // SAFETY: The allocator caller supplies a valid layout.
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        ALLOCATIONS.fetch_add(1, Relaxed);
        // SAFETY: The pointer and layout came from System, with a valid new size.
        unsafe { System.realloc(ptr, layout, size) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        // SAFETY: The pointer and layout came from System.
        unsafe { System.dealloc(ptr, layout) };
    }
}

#[global_allocator]
static ALLOCATOR: CountingAllocator = CountingAllocator;

fn measure(case: CompilationCase) -> ([u64; REPETITIONS], [usize; REPETITIONS]) {
    let prepared = PreparedCompilation::new(case);
    let mut calls = [0; REPETITIONS];
    let mut allocations = [0; REPETITIONS];
    for (call, allocation) in calls.iter_mut().zip(&mut allocations) {
        let start_calls = ffi_metrics::calls();
        let start_allocations = ALLOCATIONS.load(Relaxed);
        prepared.run_counted_sample();
        *call = ffi_metrics::calls() - start_calls;
        *allocation = ALLOCATIONS.load(Relaxed) - start_allocations;
    }
    (calls, allocations)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let output = env::args_os().nth(1).ok_or("specify a JSON output path")?;
    let (syndrome_calls, syndrome_allocations) = measure(CompilationCase::Syndrome);
    let (surface_calls, surface_allocations) = measure(CompilationCase::SurfaceD5);
    let crossings_within_budget = syndrome_calls
        .iter()
        .chain(&surface_calls)
        .all(|&count| (1..=10).contains(&count) && count == syndrome_calls[0]);
    let constant_allocations = syndrome_allocations
        .iter()
        .chain(&surface_allocations)
        .all(|&count| count == syndrome_allocations[0]);
    let report = json!({
        "compile_syndrome": {"crossings": syndrome_calls, "allocations": syndrome_allocations},
        "compile_surface_d5": {"crossings": surface_calls, "allocations": surface_allocations},
        "crossings_within_budget": crossings_within_budget,
        "constant_allocations": constant_allocations,
    });
    fs::write(output, serde_json::to_vec_pretty(&report)?)?;
    println!("### Rust C API crossings and allocation requests\n");
    println!("| Warm compile | Crossings | Allocation requests |");
    println!("| --- | --- | --- |");
    println!("| `compile_syndrome` | {syndrome_calls:?} | {syndrome_allocations:?} |");
    println!("| `compile_surface_d5` | {surface_calls:?} | {surface_allocations:?} |");
    println!("\n| Check | Pass |\n| --- | --- |");
    println!("| Equal crossing counts at or below 10 per compile | {crossings_within_budget} |");
    println!("| Equal Rust allocation counts across both workloads | {constant_allocations} |");
    Ok(())
}
