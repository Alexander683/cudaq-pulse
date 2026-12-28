// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// RUN: cudaq-pulse-opt %s "--pulse-schedule-rcp=max-drives=2 max-readouts=1 switch-penalty=3" --pulse-verify -o /dev/null

// In the last outer round, the final two 40-cycle drives are 64 cycles
// apart, but the 20-cycle drives on the same line are 65 cycles apart.
// Recombining those rounds would give that line two periods.

!d = !pulse.drive_line
!t = !pulse.tone

func.func @main() {
  %q0 = pulse.qudit_alloc {qudit = 0 : i64} : !pulse.qudit
  %q1 = pulse.qudit_alloc {qudit = 1 : i64} : !pulse.qudit
  %d0, %t0 = pulse.get_drive_line %q0 : (!pulse.qudit) -> (!d, !t)
  %d1, %t1 = pulse.get_drive_line %q1 : (!pulse.qudit) -> (!d, !t)
  %amp = arith.constant 0.1 : f64
  %zero = arith.constant 0.0 : f64
  %c20 = arith.constant 20 : i64
  %c40 = arith.constant 40 : i64
  %c60 = arith.constant 60 : i64
  %w20 = pulse.square %c20, %amp, %zero : i64, f64, f64 -> !pulse.waveform
  %w40 = pulse.square %c40, %amp, %zero : i64, f64, f64 -> !pulse.waveform
  %w60 = pulse.square %c60, %amp, %zero : i64, f64, f64 -> !pulse.waveform
  %lb = arith.constant 0 : index
  %step = arith.constant 1 : index
  %inner = arith.constant 3 : index
  %outer = arith.constant 4 : index
  %tail:4 = scf.for %i = %lb to %outer step %step iter_args(%a = %d0, %b = %d1, %ta = %t0, %tb = %t1) -> (!d, !d, !t, !t) {
    %round:4 = scf.for %j = %lb to %inner step %step iter_args(%x = %a, %y = %b, %tx = %ta, %ty = %tb) -> (!d, !d, !t, !t) {
      %p, %tp = pulse.drive %x, %w60, %tx : !d, !pulse.waveform, !t -> !d, !t
      %o, %to = pulse.drive %y, %w40, %ty : !d, !pulse.waveform, !t -> !d, !t
      %r, %tr = pulse.drive %o, %w20, %to : !d, !pulse.waveform, !t -> !d, !t
      scf.yield %p, %r, %tp, %tr : !d, !d, !t, !t
    }
    scf.yield %round#0, %round#1, %round#2, %round#3 : !d, !d, !t, !t
  }
  return
}
