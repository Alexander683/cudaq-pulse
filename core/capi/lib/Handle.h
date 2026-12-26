// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

#ifndef CUDAQ_PULSE_C_HANDLE_H
#define CUDAQ_PULSE_C_HANDLE_H

#include "CalibrationDefinitionsCore.h"
#include "Packed.h"
#include "llvm/ADT/SmallVector.h"
#include "mlir/Rewrite/FrozenRewritePatternSet.h"

#include <atomic>
#include <memory>
#include <mutex>

namespace pulse {
struct RewriteStage;
}

struct cqp_pending_definitions {
  cudaq_pulse::DefinitionTexts definitions;
  std::vector<std::pair<bool, bool>> lines;
};

struct cqp_cached_cpu_program;

enum class AmplitudeBinding {
  Ineligible,
  Scheduled,
  FirstBound,
  Source,
  Bound,
};

struct cqp_module_s {
  cqp_module_s(std::shared_ptr<mlir::MLIRContext> context,
               cudaq_pulse::DecodedModule decoded)
      : context(std::move(context)), decoded(std::move(decoded)) {}

  // Called under the handle mutex before an in-place IR mutation.
  void clearCachedModuleState() {
    cachedCpuProgram.reset();
    amplitudeVerification.reset();
    amplitudeBinding = AmplitudeBinding::Ineligible;
  }

  std::mutex mutex;
  size_t readBytes = 0;
  std::shared_ptr<mlir::MLIRContext> context;
  cudaq_pulse::DecodedModule decoded;
  std::shared_ptr<const cqp_pending_definitions> pendingDefinitions;
  llvm::SmallVector<const pulse::RewriteStage *> rewrites;
  std::shared_ptr<const mlir::FrozenRewritePatternSet> rewritePatterns;
  // Protected by mutex. An in-place IR mutation must clear this entry.
  std::shared_ptr<const cqp_cached_cpu_program> cachedCpuProgram;
  // A scheduled source and its amplitude bindings share verification of the
  // first rebind. Each result has its own module and controller checks.
  std::shared_ptr<std::atomic<bool>> amplitudeVerification;
  AmplitudeBinding amplitudeBinding = AmplitudeBinding::Ineligible;
};

#endif // CUDAQ_PULSE_C_HANDLE_H
