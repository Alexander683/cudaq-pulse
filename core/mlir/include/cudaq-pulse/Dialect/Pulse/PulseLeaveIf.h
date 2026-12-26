// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// pulse.leave_if for the code that does not take it yet: whether a process
// has one at all, and the refusal.

#pragma once

#include "llvm/ADT/ArrayRef.h"
#include "llvm/ADT/StringRef.h"
#include "mlir/IR/BuiltinAttributes.h"
#include "mlir/IR/Operation.h"

#include <atomic>
#include <cstdint>
#include <optional>

namespace pulse {

namespace detail {
/// Set when a pulse.leave_if is verified (PulseLeaveIfOp.cpp).
extern std::atomic<bool> leaveIfVerified;
} // namespace detail

/// Whether a pulse.leave_if has been verified in this process: until one
/// has, no module holds one that matters. Every module the passes see is
/// verified first (parsed, loaded, or built from a kernel), so code that
/// does not take the op asks this before it looks for one, and a program
/// without the op pays one load for it.
[[gnu::always_inline]] inline bool leaveIfVerified() {
  return detail::leaveIfVerified.load(std::memory_order_relaxed);
}

/// Refuses the first pulse.leave_if in `scope`, an error at the op that
/// names `who` (the pass or function that does not take it).
mlir::LogicalResult refuseLeaveIf(mlir::Operation *scope, llvm::StringRef who);

/// The timing properties of a pulse.leave_if, whose class only a few files
/// declare (it is generated on its own). withTiming (Timing.h) does not
/// dispatch to it, so that a program without the op pays nothing for it:
/// code that reads or writes the timing of a leave point asks it here.
struct LeaveIfTiming {
  mlir::Operation *op;
  std::optional<int64_t> getStartCycles() const;
  std::optional<int64_t> getDurationCycles() const;
  llvm::ArrayRef<int64_t> getPeriodCycles() const;
  void setStartCycles(std::optional<int64_t> start) const;
  void setDurationCycles(std::optional<int64_t> duration) const;
  void setPeriodCycles(llvm::ArrayRef<int64_t> periods) const;
};

/// Whether `op` is a pulse.leave_if (asked once one has been verified).
/// Inlined: code that walks every op asks it of each, and a program
/// without the op pays one load and branch for it.
[[gnu::always_inline]] inline bool isLeaveIf(mlir::Operation *op) {
  if (!leaveIfVerified()) [[likely]]
    return false;
  return op->getName().getStringRef() == "pulse.leave_if";
}

/// The start of `leave`, a pulse.leave_if, in iteration `iteration` of its
/// enclosing loops, if it is placed (as scheduledStart gives a timed op's).
inline std::optional<int64_t> leaveStart(mlir::Operation *leave,
                                         llvm::ArrayRef<int64_t> iteration) {
  LeaveIfTiming timing{leave};
  std::optional<int64_t> start = timing.getStartCycles();
  if (!start)
    return std::nullopt;
  llvm::ArrayRef<int64_t> periods = timing.getPeriodCycles();
  for (size_t k = 0; k < iteration.size() && k < periods.size(); ++k)
    *start += iteration[k] * periods[k];
  return start;
}

/// On a scheduled leave point: its loop's number among the loops left at
/// run time in its function, in program order (from 0).
inline constexpr llvm::StringLiteral kLeftNumberAttr = "pulse.left_number";
/// On a scheduled leave point: where each value its loop gives is ready
/// when the loop runs its rounds out, by result (-1: an untimed one), as
/// pulse.leave_ready gives it for the loop left in its first round.
inline constexpr llvm::StringLiteral kRunOutReadyAttr = "pulse.run_out_ready";
/// On a scheduled op after a loop left at run time: for each set of such
/// loops before it that run their rounds out, the others left in a round,
/// how many cycles later than placed the op starts. Indexed by the set, a
/// bit per loop by its number (kLeftNumberAttr): bit k for loop k, 2**n
/// entries for the n such loops before the op, entry 0 (none runs out) 0.
/// Each set has its own, as what follows meets the lines of other loops
/// and controllers on each: the cycles of two loops do not add up. Absent
/// where that is 0 for every set.
inline constexpr llvm::StringLiteral kRanOutCyclesAttr = "pulse.ran_out_cycles";

/// On a scheduled op after a loop left at run time: how much later than
/// placed its last execution is at most, whichever round each such loop
/// before it is left in or where it runs its rounds out. Absent where that
/// is 0.
inline constexpr llvm::StringLiteral kLatestLeftAttr = "pulse.latest_left";
/// On a scheduled leave point: where each value its loop gives is there at
/// the latest, over the same ways, by result (-1: an untimed one).
inline constexpr llvm::StringLiteral kLatestReadyAttr = "pulse.latest_ready";
/// On a scheduled op of a program on several controllers: the numbers
/// (kLeftNumberAttr) of the loops left at run time that it waits for (over a
/// sync, a condition or a tone) and that hold no line of its controller,
/// which is therefore not told how they are left.
inline constexpr llvm::StringLiteral kWaitsForLeftAttr = "pulse.waits_for_left";

/// The most loops left at run time whose rounds can run out that a
/// function's schedule counts the sets of (kRanOutCyclesAttr).
inline constexpr int64_t kMostRunOutLoops = 8;

/// kRanOutCyclesAttr of `op`: empty where it has none.
inline llvm::ArrayRef<int64_t> ranOutCycles(mlir::Operation *op) {
  if (auto by = op->getAttrOfType<mlir::DenseI64ArrayAttr>(kRanOutCyclesAttr))
    return by.asArrayRef();
  return {};
}

/// How many cycles later than placed `op` starts where the loops left at
/// run time in `set` (a bit per loop number) run their rounds out, the
/// others left in a round. A loop after `op` does not move it.
inline int64_t ranOutFor(mlir::Operation *op, uint64_t set) {
  llvm::ArrayRef<int64_t> by = ranOutCycles(op);
  return by.empty() ? 0 : by[set & (by.size() - 1)];
}

/// How many cycles later than placed `op` starts where every loop left at
/// run time before it runs its rounds out.
inline int64_t ranOutAll(mlir::Operation *op) {
  llvm::ArrayRef<int64_t> by = ranOutCycles(op);
  return by.empty() ? 0 : by.back();
}

/// On an scf.for that pulse-run-out-loops made of a loop that is left at
/// run time: it runs its whole budget, and the last value it carries is the
/// bit that says it has been left.
inline constexpr llvm::StringLiteral kRunOutAttr = "pulse.run_out";
/// On a module that holds such a loop.
inline constexpr llvm::StringLiteral kRunsOutLoopsAttr = "pulse.runs_out_loops";

/// `leave`, a pulse.leave_if, and its loop as a loop that runs its whole
/// budget (RunOutLoops.cpp): the op is gone, and the loop that takes its
/// loop's place carries the bit.
void runOutLeaveIf(mlir::Operation *leave);

} // namespace pulse
