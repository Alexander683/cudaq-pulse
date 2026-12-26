// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0
//
// The cycles the loops left at run time move each op after them on their
// longest path, for the schedule's limits and the timing report alike.
// Included after the Pulse dialect's ops.

#pragma once

#include "cudaq-pulse/Analysis/LineTrace.h"
#include "cudaq-pulse/Analysis/Timing.h"
#include "cudaq-pulse/Dialect/Pulse/PulseLeaveIf.h"
#include "llvm/ADT/DenseMap.h"
#include "llvm/ADT/STLFunctionalExtras.h"
#include "llvm/ADT/SmallVector.h"
#include "mlir/Dialect/SCF/IR/SCF.h"

#include <algorithm>
#include <cstdint>
#include <limits>
#include <optional>
#include <utility>

namespace pulse {

/// Whether `type` is a line's: what a loop's rounds move.
inline bool isShiftedLine(mlir::Type type) {
  return mlir::isa<DriveLineType, ReadoutLineType, MoveLineType,
                   CouplingLineType>(type);
}

/// `a` + `b`, at most INT64_MAX.
inline int64_t addShift(int64_t a, int64_t b) {
  int64_t sum;
  if (__builtin_add_overflow(a, b, &sum))
    return std::numeric_limits<int64_t>::max();
  return sum;
}

/// Where `op` is a loop left at run time (it holds a pulse.leave_if): its
/// number (kLeftNumberAttr) and the most cycles later than the
/// schedule places them that what follows it starts, the loop left in its
/// last round, as the timing report counts it; else nothing. Run out, each
/// op has its own (kRanOutCyclesAttr). Walked after the ops in it.
[[gnu::cold, gnu::noinline]] inline std::optional<std::pair<int64_t, int64_t>>
leftLoopRounds(mlir::Operation *op) {
  auto loop = mlir::dyn_cast<mlir::scf::ForOp>(op);
  if (!loop)
    return std::nullopt;
  for (mlir::Operation &inner : loop.getBody()->without_terminator()) {
    if (!isLeaveIf(&inner))
      continue;
    auto number = inner.getAttrOfType<mlir::IntegerAttr>(kLeftNumberAttr);
    if (!number)
      return std::nullopt;
    int64_t trips = constantTripCount(loop).value_or(1);
    llvm::ArrayRef<int64_t> periods = LeaveIfTiming{&inner}.getPeriodCycles();
    int64_t most = 0;
    if (!periods.empty() && trips > 1)
      if (__builtin_mul_overflow(trips - 1, periods.back(), &most))
        most = INT64_MAX;
    return std::pair{number.getInt(), std::max<int64_t>(most, 0)};
  }
  return std::nullopt;
}

/// The cycles the loops left at run time walked so far move each op on
/// their longest path: over each set of the loops that run out, what that
/// set moves the op (kRanOutCyclesAttr) and, for each other loop,
/// what leaving it in its last round moves the op's line (leftLoopRounds),
/// the most of these. A line a loop carries moves by its rounds, a sync's
/// lines by the most any of them has moved. A line no such loop holds keeps
/// its time. Walked in program order, each loop after the ops in it (as
/// function.walk visits them).
struct LeftShifts {
  /// Per line, by loop number: what leaving the loop in its last round
  /// moves it by.
  llvm::DenseMap<mlir::Operation *, llvm::SmallVector<int64_t, 2>> byLine;
  bool any = false;

  [[gnu::cold, gnu::noinline]] void note(mlir::Operation *op,
                                         AllocationTracer &trace) {
    if (auto sync = mlir::dyn_cast<SyncOp>(op)) {
      if (byLine.empty())
        return;
      llvm::SmallVector<int64_t, 2> most;
      llvm::SmallVector<mlir::Operation *, 4> lines;
      for (mlir::Value line : sync->getOperands())
        if (mlir::Operation *allocation = trace(line)) {
          lines.push_back(allocation);
          auto found = byLine.find(allocation);
          if (found == byLine.end())
            continue;
          if (most.size() < found->second.size())
            most.resize(found->second.size(), 0);
          for (auto [k, by] : llvm::enumerate(found->second))
            most[k] = std::max(most[k], by);
        }
      if (!most.empty())
        for (mlir::Operation *allocation : lines)
          byLine[allocation] = most;
      return;
    }
    std::optional<std::pair<int64_t, int64_t>> rounds = leftLoopRounds(op);
    if (!rounds)
      return;
    any = true;
    auto [number, shift] = *rounds;
    for (mlir::Value result : op->getResults())
      if (isShiftedLine(result.getType()))
        if (mlir::Operation *allocation = trace(result)) {
          llvm::SmallVector<int64_t, 2> &by = byLine[allocation];
          if (static_cast<int64_t>(by.size()) <= number)
            by.resize(number + 1, 0);
          by[number] = shift;
        }
  }

  /// What moves `op`, a timed op, the most of: for a set of the loops that
  /// run out, what that set moves the op itself, and what leaving each
  /// other loop in its last round moved its line. Where the set moves the
  /// op only as it moves the program's end (kRanOutLeastAttr), the end is
  /// where it is whatever the rounds moved the op's line by, and the two
  /// do not add up.
  [[gnu::cold, gnu::noinline]] int64_t of(mlir::Operation *op,
                                          AllocationTracer &trace) {
    if (!any)
      return 0;
    mlir::Operation *allocation = nullptr;
    if (op->getNumOperands() != 0 && isShiftedLine(op->getOperand(0).getType()))
      allocation = trace(op->getOperand(0));
    return ofLine(op, allocation);
  }

  /// Before note(op), where `op` is a loop left at run time: `ended` with
  /// each line it gives and the latest that line is there on the longest
  /// path, left in its last round (its controller's exit cycles after the
  /// leave) or run out. With nothing after the loop on the line, the
  /// program ends there on it.
  [[gnu::cold, gnu::noinline]] void
  leaveEnds(mlir::Operation *op,
            llvm::function_ref<void(mlir::Value, int64_t)> ended,
            AllocationTracer &trace) {
    std::optional<std::pair<int64_t, int64_t>> rounds = leftLoopRounds(op);
    if (!rounds)
      return;
    mlir::Operation *leave = nullptr;
    for (mlir::Operation &inner :
         mlir::cast<mlir::scf::ForOp>(op).getBody()->without_terminator())
      if (isLeaveIf(&inner)) {
        leave = &inner;
        break;
      }
    auto placed =
        leave->getAttrOfType<mlir::DenseI64ArrayAttr>("pulse.leave_ready");
    auto runOut =
        leave->getAttrOfType<mlir::DenseI64ArrayAttr>(kRunOutReadyAttr);
    if (!placed)
      return;
    for (auto [k, result] : llvm::enumerate(op->getResults())) {
      if (!isShiftedLine(result.getType()) ||
          k >= static_cast<size_t>(placed.size()) || placed[k] < 0)
        continue;
      int64_t end = addShift(placed[k], rounds->second);
      if (runOut && k < static_cast<size_t>(runOut.size()))
        end = std::max(end, runOut[k]);
      ended(result, addShift(end, ofLine(op, trace(result))));
    }
  }

private:
  /// of(op) where it plays on the line of `allocation` (null: on none).
  int64_t ofLine(mlir::Operation *op, mlir::Operation *allocation) const {
    llvm::ArrayRef<int64_t> line;
    if (allocation)
      if (auto found = byLine.find(allocation); found != byLine.end())
        line = found->second;
    llvm::ArrayRef<int64_t> ranOut = ranOutCycles(op);
    int64_t rounds = 0;
    for (int64_t by : line)
      rounds = addShift(rounds, by);
    if (ranOut.empty())
      return rounds;
    llvm::ArrayRef<int64_t> least = ranOut;
    if (auto own = op->getAttrOfType<mlir::DenseI64ArrayAttr>(kRanOutLeastAttr))
      least = own.asArrayRef();
    size_t bits =
        std::min<size_t>(line.size(), static_cast<size_t>(kMostRunOutLoops));
    size_t sets = std::max(ranOut.size(), size_t(1) << bits);
    int64_t most = rounds;
    for (size_t set = 1; set < sets; ++set) {
      int64_t total = least[set & (least.size() - 1)];
      for (size_t k = 0; k < line.size(); ++k)
        if (!((set >> k) & 1))
          total = addShift(total, line[k]);
      most = std::max({most, total, ranOut[set & (ranOut.size() - 1)]});
    }
    return most;
  }
};

} // namespace pulse
