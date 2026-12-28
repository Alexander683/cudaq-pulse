// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

//! Published transmon system calibration data.

#[path = "transmon/surface17.rs"]
mod surface17;

/// The eight CZ layers of the Surface17 error-correction cycle.
/// Each pair lists the auxiliary carrier first. The first four layers
/// measure Z stabilizers and the final four measure X stabilizers.
#[doc = include_str!("../python_links/system/transmon/CZ_LAYERS.md")]
pub const CZ_LAYERS: [[[i64; 2]; 3]; 8] = surface17::CZ_LAYERS;

/// The published Surface17 flux CZ as a Pulse MLIR definition named `cz`.
/// Attach it with [`super::QuantumSystem::replace_mlir_definitions`].
#[doc = include_str!("../python_links/system/transmon/transmon_surface17_flux_cz.md")]
pub const fn transmon_surface17_flux_cz() -> &'static str {
    surface17::FLUX_CZ
}
