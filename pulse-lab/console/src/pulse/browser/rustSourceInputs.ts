// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export const maxRustSourceFiles = 32;
export const maxRustInputBytes = 1024 * 1024;
export const maxRustSourceBytes = 4 * maxRustInputBytes;

export type RustSourceInput = { path: string; bytes: Uint8Array<ArrayBuffer> };
export type RustSourceBuild = { id: number; runtime: string; sources: RustSourceInput[]; target: Uint8Array<ArrayBuffer> };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function validateRustSourcePaths(paths: string[]) {
  if (!paths.length || paths.length > maxRustSourceFiles) {
    throw new Error(`A browser Rust build can stage up to ${maxRustSourceFiles} source files.`);
  }
  const names = new Set(paths);
  if (names.size !== paths.length) throw new Error("Rust source paths must be distinct.");
  for (const path of paths) {
    const parts = path.split("/");
    if (!/\.rs$/i.test(path) || /[\\\x00-\x1f\x7f]/.test(path) || parts.some(part => !part || part.startsWith(".")) ||
        encoder.encode(path).length > 512 || decoder.decode(encoder.encode(path)) !== path) {
      throw new Error(`Invalid Rust source path ${JSON.stringify(path)}.`);
    }
    for (let end = 1; end < parts.length; end++) {
      if (names.has(parts.slice(0, end).join("/"))) {
        throw new Error(`The Rust source path ${JSON.stringify(path)} overlaps a source file.`);
      }
    }
  }
}
