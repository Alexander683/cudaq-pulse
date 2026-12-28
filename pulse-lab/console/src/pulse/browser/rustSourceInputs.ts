// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export const maxRustBuildFiles = 32;
export const maxRustInputBytes = 1024 * 1024;
export const maxRustSourceBytes = 4 * maxRustInputBytes;

export type RustBuildSettings = { edition: string; crate: string; packageName: string; packageVersion: string };
export type RustSourceInput = { path: string; bytes: Uint8Array<ArrayBuffer> };
export type RustSourceBuild = {
  id: number; runtime: string; files: RustSourceInput[]; target: Uint8Array<ArrayBuffer>; settings: RustBuildSettings;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function validateRustBuildSettings(settings: RustBuildSettings) {
  if (!/^(2015|2018|2021|2024)$/.test(settings.edition) || !/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(settings.crate) ||
      (settings.packageName && !/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/.test(settings.packageName)) ||
      (settings.packageName && (settings.packageVersion.length > 128 ||
        !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[\w-]+(?:\.[\w-]+)*)?(?:\+[\w-]+(?:\.[\w-]+)*)?$/.test(settings.packageVersion))) ||
      (!settings.packageName && settings.packageVersion)) {
    throw new Error("Choose a Rust library name, a supported edition, and an explicit Cargo package version.");
  }
}

export function validateRustInputPath(path: string) {
  const bytes = encoder.encode(path);
  if (/[\\\x00-\x1f\x7f]/.test(path) ||
      path.split("/").some(part => !part || part.startsWith(".") || encoder.encode(part).length > 255) ||
      bytes.length > 512 || decoder.decode(bytes) !== path) {
    throw new Error(`Invalid Rust build path ${JSON.stringify(path)}.`);
  }
}

export function validateRustBuildPaths(paths: string[]) {
  if (!paths.length || paths.length > maxRustBuildFiles) {
    throw new Error(`A browser Rust build can stage up to ${maxRustBuildFiles} source and data files.`);
  }
  const names = new Set([...paths, "target.json"]);
  if (names.size !== paths.length + 1) throw new Error("Rust build paths must be distinct from each other and target.json.");
  for (const path of paths) {
    validateRustInputPath(path);
    const parts = path.split("/");
    for (let end = 1; end < parts.length; end++) {
      if (names.has(parts.slice(0, end).join("/"))) {
        throw new Error(`The Rust build path ${JSON.stringify(path)} overlaps another input.`);
      }
    }
  }
}
