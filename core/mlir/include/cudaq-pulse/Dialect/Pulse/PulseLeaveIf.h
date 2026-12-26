// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// pulse.leave_if for the code that does not take it yet: whether a process
// has one at all, and the refusal.

#pragma once

#include "llvm/ADT/ArrayRef.h"
#include "llvm/ADT/STLExtras.h"
#include "llvm/ADT/SmallVector.h"
#include "llvm/ADT/StringRef.h"
#include "mlir/IR/BuiltinAttributes.h"
#include "mlir/IR/Operation.h"

#include <algorithm>
#include <atomic>
#include <cstdint>
#include <iterator>
#include <optional>
#include <utility>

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
/// On a scheduled op after loops left at run time: how many cycles later
/// than placed it starts on each way out of them (LaterCycles). Absent where
/// no way out moves it.
inline constexpr llvm::StringLiteral kLaterCyclesAttr = "pulse.later_cycles";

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
/// function's schedule counts the sets of (kLaterCyclesAttr).
inline constexpr int64_t kMostRunOutLoops = 8;

/// One of the times an op after loops left at run time waits for, against
/// where it is placed, on the ways out where the loops in `out` run their
/// rounds out and the others are left in a round (each a bit per loop, by
/// kLeftNumberAttr): it is there `cycles` later than placed, and later by
/// the rounds before the one each loop in `rounds` is left in; in iteration
/// (i0, i1, ...) of the loops around the op, by i0 * periods[0] + ... more.
struct LaterTerm {
  uint64_t out = 0;
  uint64_t rounds = 0;
  int64_t cycles = 0;
  llvm::SmallVector<int64_t, 1> periods = {};

  /// Whether this is no earlier than `other` on every way out and iteration.
  bool covers(const LaterTerm &other) const {
    if (out != other.out || (other.rounds & ~rounds) != 0 ||
        cycles < other.cycles)
      return false;
    for (size_t k = 0; k < std::max(periods.size(), other.periods.size()); ++k)
      if ((k < periods.size() ? periods[k] : 0) <
          (k < other.periods.size() ? other.periods[k] : 0))
        return false;
    return true;
  }
};

/// Drop each of `terms` that another covers.
inline void dropCovered(llvm::SmallVectorImpl<LaterTerm> &terms) {
  llvm::SmallVector<LaterTerm, 4> kept;
  for (LaterTerm &term : terms) {
    if (llvm::any_of(
            kept, [&](const LaterTerm &other) { return other.covers(term); }))
      continue;
    llvm::erase_if(kept,
                   [&](const LaterTerm &other) { return term.covers(other); });
    kept.push_back(std::move(term));
  }
  terms.assign(std::make_move_iterator(kept.begin()),
               std::make_move_iterator(kept.end()));
}

/// kLaterCyclesAttr of an op, read: on a way out it starts as much later
/// than placed as the latest of the terms of the loops that run out there
/// says, and never earlier. A time that does not move with a loop, as where
/// a line of another controller is busy for longer, is so taken up by the
/// rounds before the op moves with them: a term of cycles below 0. Held as
/// the number of loops before the op, the number of loops around it that
/// `periods` counts, and each term, by `out`.
class LaterCycles {
public:
  LaterCycles() = default;
  explicit LaterCycles(mlir::Operation *op) {
    auto attr = op->getAttrOfType<mlir::DenseI64ArrayAttr>(kLaterCyclesAttr);
    if (!attr || attr.size() < 2)
      return;
    llvm::ArrayRef<int64_t> all = attr.asArrayRef();
    if (all[0] < 0 || all[0] > kMostRunOutLoops || all[1] < 0 ||
        all[1] > static_cast<int64_t>(all.size()) ||
        (all.size() - 2) % (3 + all[1]) != 0)
      return;
    raw = all;
  }

  bool empty() const { return raw.empty(); }
  /// The loops left at run time before the op.
  size_t loops() const { return raw.empty() ? 0 : raw[0]; }
  size_t size() const { return raw.empty() ? 0 : (raw.size() - 2) / width(); }
  LaterTerm operator[](size_t k) const {
    llvm::ArrayRef<int64_t> term = raw.slice(2 + k * width(), width());
    return {static_cast<uint64_t>(term[0]), static_cast<uint64_t>(term[1]),
            term[2], llvm::SmallVector<int64_t, 1>(term.drop_front(3))};
  }
  /// The array itself: two ops of equal arrays move alike.
  llvm::ArrayRef<int64_t> array() const { return raw; }
  /// Whether the op moves by other cycles in one iteration of a loop around
  /// it than in another.
  bool byIteration() const { return !raw.empty() && raw[1] > 0; }

  /// How many cycles later than placed the op starts where the loops in
  /// `out` run their rounds out, every other loop k left `rounds[k]` cycles
  /// of rounds after its first, in `iteration` of the loops around it. A
  /// loop after the op does not move it.
  int64_t on(uint64_t out, llvm::ArrayRef<int64_t> rounds,
             llvm::ArrayRef<int64_t> iteration = {}) const {
    if (raw.empty())
      return 0;
    out &= (uint64_t(1) << raw[0]) - 1;
    int64_t most = 0;
    for (size_t at = 2; at < raw.size(); at += width()) {
      if (static_cast<uint64_t>(raw[at]) != out)
        continue;
      int64_t later = raw[at + 2];
      for (size_t k = 0; k < rounds.size(); ++k)
        if ((static_cast<uint64_t>(raw[at + 1]) >> k) & 1)
          later += rounds[k];
      for (size_t k = 0;
           k < static_cast<size_t>(raw[1]) && k < iteration.size(); ++k)
        later += raw[at + 3 + k] * iteration[k];
      most = std::max(most, later);
    }
    return most;
  }

  /// The attribute that holds `terms`, of an op after `loops` such loops;
  /// null where none moves it.
  static mlir::DenseI64ArrayAttr get(mlir::MLIRContext *context, size_t loops,
                                     llvm::SmallVectorImpl<LaterTerm> &terms) {
    dropCovered(terms);
    size_t levels = 0;
    llvm::erase_if(terms, [&](const LaterTerm &term) {
      return term.rounds == 0 && term.cycles <= 0 &&
             llvm::all_of(term.periods, [](int64_t by) { return by <= 0; });
    });
    for (const LaterTerm &term : terms)
      for (size_t k = 0; k < term.periods.size(); ++k)
        if (term.periods[k] != 0)
          levels = std::max(levels, k + 1);
    if (terms.empty())
      return {};
    llvm::stable_sort(terms, [](const LaterTerm &a, const LaterTerm &b) {
      return std::pair(a.out, a.rounds) < std::pair(b.out, b.rounds);
    });
    llvm::SmallVector<int64_t, 16> all{static_cast<int64_t>(loops),
                                       static_cast<int64_t>(levels)};
    for (const LaterTerm &term : terms) {
      all.append({static_cast<int64_t>(term.out),
                  static_cast<int64_t>(term.rounds), term.cycles});
      for (size_t k = 0; k < levels; ++k)
        all.push_back(k < term.periods.size() ? term.periods[k] : 0);
    }
    return mlir::DenseI64ArrayAttr::get(context, all);
  }

private:
  size_t width() const { return 3 + static_cast<size_t>(raw[1]); }
  llvm::ArrayRef<int64_t> raw;
};

/// How many cycles later than placed `op` starts where every loop left at
/// run time before it runs its rounds out.
inline int64_t ranOutAll(mlir::Operation *op,
                         llvm::ArrayRef<int64_t> iteration = {}) {
  return LaterCycles(op).on(~uint64_t(0), {}, iteration);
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
