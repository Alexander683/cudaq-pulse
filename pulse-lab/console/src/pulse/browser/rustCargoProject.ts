// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { parse } from "smol-toml";
import { type RustBuildSettings, validateRustBuildPaths, validateRustBuildSettings, validateRustInputPath } from "./rustSourceInputs";

type Table = Record<string, unknown>;
type FilePlan = { path: string; guestPath: string };
type CargoManifest = { path: string; text: string };
type BuildPlan = { files: FilePlan[]; settings: RustBuildSettings };

const directoryOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const cargoName = "Cargo.toml";
// The prelinked runtime is built from tools/pages/rust-recorder/Cargo.lock.
const dependencies = {
  "cudaq-pulse": { version: [0, 0, 0], features: ["macros"] },
  "serde_json": { version: [1, 0, 157], features: ["alloc", "arbitrary_precision", "float_roundtrip", "preserve_order", "raw_value", "std"] },
};

export function cargoManifestPath(source: string, paths: string[]) {
  const files = new Set(paths);
  const pieces = source.split("/");
  for (let end = pieces.length - 1; end >= 0; end--) {
    const path = [...pieces.slice(0, end), cargoName].join("/");
    if (files.has(path)) return path;
  }
}

function table(value: unknown, label: string): Table {
  if (value === undefined) return {};
  if (value === null || typeof value !== "object" || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new Error(`Cargo.toml requires an explicit ${label} table.`);
  }
  return value as Table;
}

function compatibleVersion(requirement: string, pinned: number[]) {
  if (requirement === "*") return true;
  const match = /^([=~^]?)(\d+(?:\.\d+){0,2})(\.\*)?$/.exec(requirement.trim());
  if (!match) return false;
  const [, operator, version, wildcard] = match;
  const parts = version.split(".").map(Number);
  if (wildcard || operator === "=") {
    return (!wildcard || !operator && parts.length < 3) && parts.every((part, index) => part === pinned[index]);
  }
  const firstDifference = pinned.findIndex((part, index) => part !== (parts[index] ?? 0));
  if (firstDifference >= 0 && pinned[firstDifference] < (parts[firstDifference] ?? 0)) return false;
  const requiredPrefix = operator === "~" ? Math.min(2, parts.length) :
    parts[0] > 0 || parts.length === 1 ? 1 : parts[1] > 0 || parts.length === 2 ? 2 : 3;
  return parts.slice(0, requiredPrefix).every((part, index) => part === pinned[index]);
}

function checkDependencies(value: unknown) {
  for (const [name, dependency] of Object.entries(table(value, "[dependencies]"))) {
    if (!Object.prototype.hasOwnProperty.call(dependencies, name)) {
      throw new Error(`The browser Rust compiler does not bundle Cargo dependency ${JSON.stringify(name)}.`);
    }
    const pinned = dependencies[name as keyof typeof dependencies];
    const spec = typeof dependency === "string" ? { version: dependency } : table(dependency, `[dependencies.${name}]`);
    const supported = ["version", "path", "features", "default-features"];
    const localSdk = name === "cudaq-pulse" && typeof spec.path === "string" && spec.path.trim();
    const features = spec.features ?? [];
    if (Object.keys(spec).some(key => !supported.includes(key)) ||
        (spec.path !== undefined && !localSdk) || (spec["default-features"] !== undefined && spec["default-features"] !== true) ||
        !Array.isArray(features) || features.some(feature => typeof feature !== "string" || !pinned.features.includes(feature)) ||
        (spec.version === undefined ? !localSdk :
          typeof spec.version !== "string" || !compatibleVersion(spec.version, pinned.version))) {
      throw new Error(`Cargo dependency ${name} must use the bundled ${pinned.version.join(".")} package and features.`);
    }
  }
}

export function planRustBuild(source: string, paths: string[], manifest?: CargoManifest): BuildPlan {
  const workspace = new Set([...paths, source]);
  const directory = directoryOf(manifest?.path ?? source);
  let settings = { edition: "2024", crate: "pulse_lab_browser_recorder", packageName: "", packageVersion: "" };
  let files: FilePlan[];
  if (manifest === undefined) {
    const relatives = [...workspace].filter(path => path !== source && path.startsWith(directory) && /\.rs$/i.test(path)).sort();
    files = [source, ...relatives].map(path => ({ path, guestPath: `src/${path.slice(directory.length)}` }));
  } else {
    const document: Table = parse(manifest.text);
    const pkg = table(document.package, "[package]");
    const lib = table(document.lib, "[lib]");
    if (typeof pkg.name !== "string" || (pkg.edition !== undefined && typeof pkg.edition !== "string") ||
        (pkg.version !== undefined && typeof pkg.version !== "string") || (lib.name !== undefined && typeof lib.name !== "string") ||
        (lib.path !== undefined && typeof lib.path !== "string")) {
      throw new Error("Use an explicit Cargo package name and library settings for browser Rust.");
    }
    if ((pkg.build !== undefined && pkg.build !== false) ||
        (pkg.build !== false && workspace.has(directory + "build.rs")) ||
        Object.keys(table(document["build-dependencies"], "[build-dependencies]")).length ||
        Object.keys(table(document.target, "[target]")).length ||
        Object.entries(table(document.features, "[features]")).some(([key, value]) =>
          key !== "default" || !Array.isArray(value) || value.length)) {
      throw new Error("The browser Rust compiler supports libraries with fixed dependencies and no Cargo build scripts or custom features.");
    }
    if (lib["proc-macro"] || (lib["crate-type"] !== undefined &&
        (!Array.isArray(lib["crate-type"]) || !lib["crate-type"].includes("cdylib")))) {
      throw new Error("Use a Cargo library with the cdylib crate type for a browser recorder.");
    }
    checkDependencies(document.dependencies);
    settings = {
      edition: pkg.edition ?? "2015",
      crate: (lib.name ?? pkg.name).replace(/-/g, "_"),
      packageName: pkg.name,
      packageVersion: pkg.version ?? "0.0.0",
    };
    const entry = (lib.path ?? "src/lib.rs").replace(/^(?:\.\/)+/, "");
    if (!/\.rs$/i.test(entry)) throw new Error("Choose a Rust library source file in Cargo.toml.");
    validateRustBuildPaths([entry]);
    if (!workspace.has(directory + entry)) throw new Error(`Save the Cargo library source ${directory + entry}.`);
    const packageFiles = [...workspace].filter(path => path.startsWith(directory)).sort();
    const nestedPackages = packageFiles.filter(path => path !== manifest.path && path.endsWith("/Cargo.toml")).map(directoryOf);
    const relativePaths = packageFiles.filter(path => path !== directory + entry &&
      path !== directory + "target.json" && !path.startsWith(directory + "target/") &&
      !nestedPackages.some(nested => path.startsWith(nested)));
    files = [directory + entry, ...relativePaths].map(path => ({ path, guestPath: path.slice(directory.length) }));
    if (!files.some(file => file.path === source)) throw new Error("Choose a Rust source in the Cargo library package.");
  }
  validateRustBuildSettings(settings);
  for (const file of files) validateRustInputPath(file.path);
  validateRustBuildPaths(files.map(file => file.guestPath));
  return { files, settings };
}
