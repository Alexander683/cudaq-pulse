// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

#include "ControllerUnroll.h"

#include <array>
#include <cassert>
#include <limits>
#include <string_view>
#include <utility>

using cudaq_pulse::controller_export::planUnroll;
using cudaq_pulse::controller_export::UnrollEventLimit;
using cudaq_pulse::controller_export::Value;

namespace {

Value event(const char *kind) { return Value::Object{{"kind", kind}}; }

Value loop(int64_t trips, Value::Array events) {
  return Value::Object{
      {"kind", "loop"}, {"trips", Value(trips)}, {"body", std::move(events)}};
}

Value structured(Value::Array events) {
  return Value::Object{{"format", "cudaq-pulse.controller/2"},
                       {"lines", Value::Array{}},
                       {"waveforms", Value::Array{}},
                       {"events", std::move(events)},
                       {"controller", Value()},
                       {"links", Value::Object{}}};
}

template <typename Error>
void checkError(const Value &document, std::size_t limit,
                std::string_view message) {
  try {
    (void)planUnroll(document, limit);
    assert(false && "expected an unroll error");
  } catch (const Error &error) {
    assert(error.what() == message);
  }
}

void nestedCounts() {
  const Value document =
      structured({event("play"),
                  loop(2, {event("readout"),
                           loop(3, {event("frame_update"), event("wait")}),
                           event("sync")}),
                  event("answer")});
  const auto plan = planUnroll(document, 18);
  assert(!plan.passthrough && plan.occurrences == 18);
  constexpr std::array<std::size_t, 8> ends = {1, 7, 3, 6, 5, 6, 7, 8};
  constexpr std::array<std::size_t, 8> counts = {1, 16, 1, 6, 1, 1, 1, 1};
  assert(plan.events.size() == ends.size());
  for (std::size_t index = 0; index < ends.size(); ++index) {
    assert(plan.events[index].subtreeEnd == ends[index]);
    assert(plan.events[index].occurrences == counts[index]);
  }
  const auto &roots = std::get<Value::Array>(document.find("events")->data);
  assert(plan.events[0].source == &roots[0]);
  assert(plan.events[7].source == &roots[2]);
  checkError<UnrollEventLimit>(document, 17,
                               "unrolling needs more than 17 output events");
}

void emptyAndOversized() {
  const int64_t huge = std::numeric_limits<int64_t>::max();
  const auto document =
      structured({loop(0, {loop(huge, {event("wait")})}), loop(huge, {})});
  const auto plan = planUnroll(document, 0);
  assert(plan.occurrences == 0 && plan.events.size() == 4);
  assert(plan.events[0].occurrences == 0);
  assert(!plan.events[1].occurrences);
  assert(plan.events[3].occurrences == 0);

  const auto oversized = structured({loop(huge, {loop(3, {event("play")})})});
  checkError<UnrollEventLimit>(oversized, 256,
                               "unrolling needs more than 256 output events");
}

void formatAndStructure() {
  const auto flat =
      planUnroll(Value::Object{{"format", "cudaq-pulse.controller/1"}}, 0);
  assert(flat.passthrough && flat.events.empty());
  checkError<std::invalid_argument>(
      Value::Object{{"format", "cudaq-pulse.controller/2"}}, 0,
      "cannot unroll a format /2 program without 'lines'");
  checkError<std::invalid_argument>(
      structured({event("loop")}), 1,
      "unroll() expects a nonnegative trip count");
  checkError<std::invalid_argument>(
      structured({loop(0, {event("z"), event("a")})}), 0,
      "cannot unroll events of kind 'a', 'z'");
}

} // namespace

int main() {
  nestedCounts();
  emptyAndOversized();
  formatAndStructure();
}
