// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

use std::{
    io::{self, ErrorKind},
    panic::{UnwindSafe, catch_unwind},
};

use cudaq_pulse::gpu::{GpuRuntime, GpuRuntimeError, GpuRuntimeOptions};

#[path = "fixtures/gpu_runtime.rs"]
mod mock;

fn run_child(check: impl FnOnce() + UnwindSafe) {
    // SAFETY: This standalone program has not started any threads. Its only
    // runtime is the explicit mock library, which does not start threads.
    let pid = unsafe { libc::fork() };
    assert!(pid >= 0, "fork: {}", io::Error::last_os_error());
    if pid == 0 {
        // SAFETY: The timeout applies to this child process only.
        unsafe { libc::alarm(10) };
        let status = i32::from(catch_unwind(check).is_err());
        // SAFETY: Exit without running process-wide destructors inherited
        // from the parent or dropping its loaded runtime.
        unsafe { libc::_exit(status) };
    }

    let mut status = 0;
    loop {
        // SAFETY: pid identifies this child and status lives across the call.
        let waited = unsafe { libc::waitpid(pid, &mut status, 0) };
        if waited == pid {
            break;
        }
        let error = io::Error::last_os_error();
        assert_eq!(error.kind(), ErrorKind::Interrupted, "waitpid: {error}");
    }
    assert!(
        libc::WIFEXITED(status) && libc::WEXITSTATUS(status) == 0,
        "GPU fork probe exited with wait status {status}"
    );
}

fn main() {
    let fixture = mock::FixtureDirectory::new();
    let library = fixture.build_runtime(1, 0);
    let options = GpuRuntimeOptions {
        library: Some(&library),
        ..GpuRuntimeOptions::default()
    };
    let oracle: serde_json::Value = serde_json::from_str(include_str!(
        "../../../tests/parity/fixtures/frontend_diagnostics.json"
    ))
    .unwrap();
    let expected = &oracle["gpu_after_fork"];

    run_child(|| assert_eq!(GpuRuntime::load_with(&options).unwrap().device_count(), 1));
    let runtime = GpuRuntime::load_with(&options).unwrap();
    run_child(|| {
        let error = GpuRuntime::load_with(&options).unwrap_err();
        assert!(matches!(error, GpuRuntimeError::DeviceUnavailable(_)));
        assert_eq!(expected["kind"], "GpuDeviceUnavailableError");
        assert_eq!(error.to_string(), expected["exact_message"]);
        assert!(error.location().is_none() && expected["location"].is_null());
        assert_eq!(
            error.problems().count(),
            expected["problems"].as_array().unwrap().len()
        );
        let cause = std::error::Error::source(&error)
            .and_then(|cause| cause.downcast_ref::<cudaq_pulse::Error>())
            .unwrap();
        assert!(cause.error_code().is_none() && expected["code"].is_null());
    });
    assert_eq!(runtime.device_count(), 1);
    assert_eq!(GpuRuntime::load_with(&options).unwrap().device_count(), 1);
}
