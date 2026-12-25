// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::mem::{offset_of, size_of};

use cudaq_pulse_sys::{
    CQP_ABI_MAJOR, cqp_collapse_entry, cqp_collapse_operator, cqp_complex_f64,
    cqp_control_system_input, cqp_cpu_program_options, cqp_exchange_coupling, cqp_flux_tuning,
    cqp_flux_tuning_point, cqp_span_f64, cqp_span_i64, cqp_static_zz,
};

// The standalone C ABI is distributed for 64-bit Linux and macOS. The
// simulation options can grow, but the offsets of existing fields and the
// element widths of their fixed-stride input arrays stay stable.
#[test]
#[cfg(target_pointer_width = "64")]
fn abi_one_simulation_record_layout() {
    assert_eq!(CQP_ABI_MAJOR, 1);
    assert_eq!(size_of::<cqp_complex_f64>(), 16);
    assert_eq!(size_of::<cqp_span_f64>(), 24);
    assert_eq!(size_of::<cqp_span_i64>(), 24);
    assert_eq!(size_of::<cqp_collapse_entry>(), 32);
    assert_eq!(size_of::<cqp_collapse_operator>(), 32);
    assert_eq!(size_of::<cqp_static_zz>(), 56);
    assert_eq!(size_of::<cqp_exchange_coupling>(), 32);
    assert_eq!(size_of::<cqp_flux_tuning_point>(), 32);
    assert_eq!(size_of::<cqp_flux_tuning>(), 32);
    assert_eq!(
        offset_of!(cqp_cpu_program_options, thermal_populations),
        216
    );
    assert_eq!(offset_of!(cqp_cpu_program_options, collapse_operators), 240);
    assert_eq!(offset_of!(cqp_cpu_program_options, static_zz), 256);
    assert_eq!(offset_of!(cqp_cpu_program_options, exchange_couplings), 272);
    assert_eq!(offset_of!(cqp_cpu_program_options, qudit_frequency_hz), 288);
    assert_eq!(offset_of!(cqp_cpu_program_options, flux_tunings), 312);
}

#[test]
#[cfg(target_pointer_width = "64")]
fn abi_one_control_alignment_prefix() {
    assert_eq!(
        offset_of!(cqp_control_system_input, unclocked_alignment_tolerances),
        112
    );
}
