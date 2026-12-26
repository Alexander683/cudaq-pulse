// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0
//
// The most the loops left at run time move each op after them, and where
// they end at the latest, for the schedule's limits and the timing report
// alike. Included after the Pulse dialect's ops.

#pragma once

#include "cudaq-pulse/Dialect/Pulse/PulseLeaveIf.h"
#include "llvm/ADT/STLExtras.h"
#include "llvm/ADT/STLFunctionalExtras.h"
#include "mlir/Dialect/SCF/IR/SCF.h"
#include "mlir/IR/BuiltinAttributes.h"
#include "mlir/IR/Operation.h"

#include <cstdint>
#include <limits>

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

/// How much later than placed the last execution of `op` is at most, over
/// every way out of the loops left at run time before it, as the schedule
/// placed each (kLatestLeftAttr).
inline int64_t latestLeft(mlir::Operation *op) {
  auto by = op->getAttrOfType<mlir::IntegerAttr>(kLatestLeftAttr);
  return by ? by.getInt() : 0;
}

/// Where `value` is given by a loop left at run time that gives the same
/// value of a round however it ends (what the round read before the leave
/// point and does not read again after it): that value, in the loop's body;
/// else null.
inline mlir::Value readInRound(mlir::Value value) {
  if (!leaveIfVerified()) [[likely]]
    return {};
  auto loop = value.getDefiningOp<mlir::scf::ForOp>();
  if (!loop)
    return {};
  unsigned index = mlir::cast<mlir::OpResult>(value).getResultNumber();
  for (mlir::Operation &op : loop.getBody()->without_terminator()) {
    if (!isLeaveIf(&op))
      continue;
    mlir::Value read = op.getOperand(index + 1);
    mlir::Value yielded = loop.getBody()->getTerminator()->getOperand(index);
    mlir::Operation *def = read.getDefiningOp();
    if (def && loop->isProperAncestor(def) &&
        (yielded == read || yielded == op.getResult(index)))
      return read;
    return {};
  }
  return {};
}

/// Where `op` is the leave point of a loop left at run time: `ended` with
/// each line the loop gives and the latest that line is there on any way
/// (kLatestReadyAttr): left in its last round, its controller's exit cycles
/// after the leave point, or run out. With nothing after the loop on the
/// line, the program ends there on it.
inline void eachLeftEnd(mlir::Operation *op,
                        llvm::function_ref<void(mlir::Value, int64_t)> ended) {
  if (!isLeaveIf(op)) [[likely]]
    return;
  auto latest = op->getAttrOfType<mlir::DenseI64ArrayAttr>(kLatestReadyAttr);
  if (!latest)
    return;
  for (auto [line, end] :
       llvm::zip(op->getParentOp()->getResults(), latest.asArrayRef()))
    if (end >= 0 && isShiftedLine(line.getType()))
      ended(line, end);
}

} // namespace pulse
