// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

//! Raw bindings to the CUDA-Q Pulse C library.

#[allow(non_camel_case_types, non_snake_case, non_upper_case_globals)]
mod bindings;

pub mod error_codes;
pub mod packed_schema;

#[cfg(not(feature = "count-ffi"))]
pub use bindings::*;

/// Call counts for Rust benchmarks of the native boundary.
#[cfg(feature = "count-ffi")]
pub mod ffi_metrics {
    use std::cell::Cell;

    thread_local! {
        static CALLS: Cell<u64> = const { Cell::new(0) };
    }

    /// Count C API calls made on the current thread.
    pub fn calls() -> u64 {
        CALLS.with(Cell::get)
    }

    pub(crate) fn record_call() {
        CALLS.with(|calls| calls.set(calls.get() + 1));
    }
}

#[cfg(feature = "count-ffi")]
macro_rules! counted_functions {
    ($(pub fn $name:ident($($arg:ident: $ty:ty),* $(,)?) $(-> $ret:ty)?;)*) => {
        $(
            pub unsafe extern "C" fn $name($($arg: $ty),*) $(-> $ret)? {
                super::ffi_metrics::record_call();
                // SAFETY: Forward the caller's C API arguments without changes.
                unsafe { super::bindings::$name($($arg),*) }
            }
        )*
    };
}

#[cfg(feature = "count-ffi")]
#[allow(clippy::missing_safety_doc)]
mod counted;

#[cfg(feature = "count-ffi")]
pub use counted::*;
