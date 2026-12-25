// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// RUN: %cqp_capi_test | FileCheck %s

#include "cudaq-pulse-c/cudaq_pulse.h"

#include <assert.h>
#include <inttypes.h>
#include <pthread.h>
#include <stdio.h>
#include <string.h>

#define CHECK_RECORD_SIZE(record)                                              \
  _Static_assert(offsetof(record, size) == 0, #record)
CHECK_RECORD_SIZE(cqp_build_inputs);
CHECK_RECORD_SIZE(cqp_classical_schema);
CHECK_RECORD_SIZE(cqp_collapse_entry);
CHECK_RECORD_SIZE(cqp_collapse_operator);
CHECK_RECORD_SIZE(cqp_control_controller_input);
CHECK_RECORD_SIZE(cqp_control_line_input);
CHECK_RECORD_SIZE(cqp_control_link_input);
CHECK_RECORD_SIZE(cqp_control_peer_input);
CHECK_RECORD_SIZE(cqp_control_program_limit_input);
CHECK_RECORD_SIZE(cqp_control_system_input);
CHECK_RECORD_SIZE(cqp_control_text);
CHECK_RECORD_SIZE(cqp_controller_limits);
CHECK_RECORD_SIZE(cqp_cpu_interval);
CHECK_RECORD_SIZE(cqp_cpu_program_options);
CHECK_RECORD_SIZE(cqp_cpu_simulation);
CHECK_RECORD_SIZE(cqp_cpu_window);
CHECK_RECORD_SIZE(cqp_exchange_coupling);
CHECK_RECORD_SIZE(cqp_export_options);
CHECK_RECORD_SIZE(cqp_flux_tuning);
CHECK_RECORD_SIZE(cqp_flux_tuning_point);
CHECK_RECORD_SIZE(cqp_gpu_runtime_options);
CHECK_RECORD_SIZE(cqp_load_definition);
CHECK_RECORD_SIZE(cqp_load_dispatch_key);
CHECK_RECORD_SIZE(cqp_load_latency);
CHECK_RECORD_SIZE(cqp_load_link_id);
CHECK_RECORD_SIZE(cqp_load_options);
CHECK_RECORD_SIZE(cqp_load_qudit_lines);
CHECK_RECORD_SIZE(cqp_load_text);
CHECK_RECORD_SIZE(cqp_load_value);
CHECK_RECORD_SIZE(cqp_qudit_limit);
CHECK_RECORD_SIZE(cqp_read_options);
CHECK_RECORD_SIZE(cqp_qudit_placement);
CHECK_RECORD_SIZE(cqp_schedule_options);
CHECK_RECORD_SIZE(cqp_span_complex_f64);
CHECK_RECORD_SIZE(cqp_span_f64);
CHECK_RECORD_SIZE(cqp_span_i64);
CHECK_RECORD_SIZE(cqp_static_zz);
CHECK_RECORD_SIZE(cqp_waveform_input_node);
CHECK_RECORD_SIZE(cqp_waveform_parameter);
CHECK_RECORD_SIZE(cqp_wire_descriptor);
CHECK_RECORD_SIZE(cqp_wire_output);
CHECK_RECORD_SIZE(cqp_wire_packet);
CHECK_RECORD_SIZE(cqp_wire_type);
CHECK_RECORD_SIZE(cqp_wire_value);
#undef CHECK_RECORD_SIZE

_Static_assert(sizeof(cqp_complex_f64) == 2 * sizeof(double),
               "complex scalar stride");

static void *check_thread(void *context) {
  const cqp_error *const *main_error = (const cqp_error *const *)context;
  const cqp_error *thread_error = cqp_last_error();
  assert(thread_error != *main_error);
  assert(thread_error->status == CQP_OK);
  return NULL;
}

int main(void) {
  uint32_t version = cqp_abi_version();
  assert(version >> 16 == CQP_ABI_MAJOR);
  assert((version & UINT32_C(0xffff)) == CQP_ABI_MINOR);
  printf("ABI: %" PRIu32 ".%" PRIu32 "\n", version >> 16,
         version & UINT32_C(0xffff));
  // CHECK: ABI: {{[0-9]+\.[0-9]+}}

  const char *stamp = cqp_build_stamp();
  assert(stamp != NULL);
  assert(strlen(stamp) == 16);
  printf("Build stamp: %s\n", stamp);
  // CHECK: Build stamp: {{[0-9a-f]{16}$}}

  const cqp_error *error = cqp_last_error();
  assert(error == cqp_last_error());
  assert(error->size == sizeof(*error));
  assert(error->status == CQP_OK);
  assert(error->code == CQP_CODE_NONE);
  assert(error->packed_word == -1);
  assert(error->message == NULL);

  pthread_t thread;
  assert(pthread_create(&thread, NULL, check_thread, &error) == 0);
  assert(pthread_join(thread, NULL) == 0);
  return 0;
}
