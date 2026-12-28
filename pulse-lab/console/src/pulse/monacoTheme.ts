// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Theme } from "../stores/experimentStore";

/** Monaco has no Retro palette; the light editor matches its beige surfaces better than the dark one. */
export function monacoThemeFor(theme: Theme): "vs" | "vs-dark" {
  return theme === "nvidia-light" || theme === "nvidia-retro" ? "vs" : "vs-dark";
}
