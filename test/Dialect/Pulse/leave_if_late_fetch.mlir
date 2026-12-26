// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// RUN: cudaq-pulse-opt %s --pulse-schedule-asap --pulse-verify | FileCheck %s
// RUN: cudaq-pulse-opt %s --pulse-schedule-alap --pulse-verify | FileCheck %s

// A loop that is left at run time holds every line of its controllers, a
// line first fetched after it too: the fetch, in an arm of an if after the
// loop as well, moves up to the loop, and what that line plays waits for
// the leave point. (leave_if_late_fetch_invalid.mlir: a fetch
// that cannot move up.)

!d = !pulse.drive_line
!r = !pulse.readout_line
!t = !pulse.tone
!w = !pulse.waveform
!m = !pulse.measurement

// CHECK-LABEL: func.func @fetched_in_an_arm
// CHECK: pulse.get_drive_line
// CHECK: pulse.get_drive_line
// CHECK: scf.for
// CHECK: pulse.leave_if {{.*}}start_cycles = 800 : i64}>
// CHECK: scf.if
// CHECK-NOT: pulse.get_drive_line
// CHECK: pulse.drive {{.*}}start_cycles = 800 : i64}>
func.func @fetched_in_an_arm() {
  %q0 = pulse.qudit_alloc {qudit = 0 : i64} : !pulse.qudit
  %q1 = pulse.qudit_alloc {qudit = 1 : i64} : !pulse.qudit
  %d0, %t0 = pulse.get_drive_line %q0 : (!pulse.qudit) -> (!d, !t)
  %r0, %u0 = pulse.get_readout_line %q0 : (!pulse.qudit) -> (!r, !t)
  %amp = arith.constant 0.1 : f64
  %zero = arith.constant 0.0 : f64
  %c400 = arith.constant 400 : i64
  %c40 = arith.constant 40 : i64
  %c0 = arith.constant 0 : index
  %c1 = arith.constant 1 : index
  %c4 = arith.constant 4 : index
  %true = arith.constant true
  %ro = pulse.square %c400, %amp, %zero : i64, f64, f64 -> !w
  %x = pulse.square %c40, %amp, %zero : i64, f64, f64 -> !w
  %r7, %u7, %m7 = pulse.readout %r0, %ro, %u0, iq : !r, !w, !t -> !r, !t, !m
  %before = pulse.is_set %m7 : !m -> i1
  %d9, %t9, %r9, %u9 = scf.for %i = %c0 to %c4 step %c1 iter_args(%d = %d0, %t = %t0, %r = %r7, %u = %u7) -> (!d, !t, !r, !t) {
    %r1, %u1, %m = pulse.readout %r, %ro, %u, iq : !r, !w, !t -> !r, !t, !m
    %d1, %r2 = pulse.sync %d, %r1 : !d, !r -> !d, !r
    %one = pulse.is_set %m : !m -> i1
    %zero_read = arith.xori %one, %true : i1
    %d5, %t5, %r5, %u5 = pulse.leave_if %zero_read, %d1, %t, %r2, %u1 : !d, !t, !r, !t
    %d3, %t3 = pulse.drive %d5, %x, %t5 : !d, !w, !t -> !d, !t
    %d4, %r3 = pulse.sync %d3, %r5 : !d, !r -> !d, !r
    scf.yield %d4, %t3, %r3, %u5 : !d, !t, !r, !t
  }
  scf.if %before {
    %d7, %t7 = pulse.get_drive_line %q1 : (!pulse.qudit) -> (!d, !t)
    %d8, %t8 = pulse.drive %d7, %x, %t7 : !d, !w, !t -> !d, !t
  }
  return
}
