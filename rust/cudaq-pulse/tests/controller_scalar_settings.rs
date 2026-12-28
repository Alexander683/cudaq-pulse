// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use cudaq_pulse::system::QuantumSystem;
use serde_json::{Value, json};

#[test]
fn controller_scalar_settings_match_python() {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/controller_scalar_settings.json"
    ))
    .unwrap();
    let source: Value = serde_json::from_str(include_str!(
        "../../../tests/parity/systems/oscillator.system.json"
    ))
    .unwrap();
    for (name, record) in expected["records"].as_object().unwrap() {
        let mut system = source.clone();
        system["control_system"] = json!({"controllers": [record]});
        let system =
            QuantumSystem::from_dict(&system).unwrap_or_else(|error| panic!("{name}: {error}"));
        assert!(system.controller_settings(1).unwrap().is_none());
        let settings = system.controller_settings(0).unwrap().unwrap();
        let actual = json!({
            "clock_ghz": settings.clock_ghz,
            "cycles_per_timestep": settings.cycles_per_timestep,
            "instruction_cycles": settings.instruction_cycles,
            "min_idle_cycles": settings.min_idle_cycles,
            "min_pulse_cycles": settings.min_pulse_cycles,
            "max_pulse_cycles": settings.max_pulse_cycles,
            "sample_rate_ghz": settings.sample_rate_ghz,
            "waveform_memory_samples": settings.waveform_memory_samples,
            "max_frequencies_per_line": settings.max_frequencies_per_line,
            "max_amplitude": settings.max_amplitude,
            "detector_recovery_cycles": settings.detector_recovery_cycles,
            "feedback_latency_cycles": settings.feedback_latency_cycles,
            "acquisition_stop_dead_cycles": settings.acquisition_stop_dead_cycles,
            "max_pulses": settings.max_pulses,
            "max_fine_delay_ns": settings.max_fine_delay_ns,
            "alignment_tolerance_cycles": settings.alignment_tolerance_cycles,
            "supports_timeouts": settings.supports_timeouts,
            "max_instructions": settings.max_instructions,
            "max_program_duration": settings.max_program_duration,
            "waveform_memory": settings.waveform_memory,
            "persistent_frames": settings.persistent_frames,
            "blocks_on_calls": settings.blocks_on_calls,
            "space_updates": settings.space_updates,
            "clock_skew_cycles": settings.clock_skew_cycles,
            "model": settings.model,
            "version": settings.version,
            "max_slew_per_ns": settings.max_slew_per_ns,
            "max_frequency_offset_hz": settings.max_frequency_offset_hz,
            "max_condition_readouts": settings.max_condition_readouts,
            "fine_delay_step_ns": settings.fine_delay_step_ns,
        });
        for (key, value) in actual.as_object().unwrap() {
            let want = &expected["settings"][name][key];
            if value.is_f64() && want.is_number() {
                assert_eq!(value.as_f64(), want.as_f64(), "{name}.{key}");
            } else {
                assert_eq!(value, want, "{name}.{key}");
            }
        }
    }

    let mut source = source;
    source["control_system"] = json!({"controllers": [{"acquisition_stop_dead_cycles": 8.0}]});
    let system = QuantumSystem::from_dict(&source).unwrap();
    assert_eq!(
        system
            .controller_settings(0)
            .unwrap()
            .unwrap()
            .acquisition_stop_dead_cycles,
        8,
    );
}
