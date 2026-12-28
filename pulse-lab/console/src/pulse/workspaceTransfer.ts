// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export const workspaceFormat = "cudaq-pulse.lab.workspace/1";
export const workspaceTransferLimit = 4 * 1024 * 1024;

export interface WorkspaceBundle {
  format: typeof workspaceFormat;
  name: string;
  default_recipe?: string;
  files: Array<{ path: string; text: string; revision: string }>;
}

export interface WorkspaceExport {
  bundle: WorkspaceBundle;
  omitted: string[];
}

const utf8 = new TextEncoder();

export function readWorkspaceBundle(value: unknown): WorkspaceBundle {
  const bundle = value as Partial<WorkspaceBundle> | null;
  if (!bundle || bundle.format !== workspaceFormat || typeof bundle.name !== "string" || !bundle.name.trim() ||
      bundle.name.includes("\0") || /\p{Surrogate}/u.test(bundle.name) || !Array.isArray(bundle.files)) {
    throw new Error("Choose a Pulse Lab workspace bundle.");
  }
  if (utf8.encode(JSON.stringify(bundle)).byteLength > workspaceTransferLimit) {
    throw new Error("Workspace bundles can contain at most 4 MiB.");
  }
  const paths = new Set<string>();
  for (const input of bundle.files) {
    if (typeof input?.path !== "string" || input.path.includes("\\") || input.path.split("/").some(part =>
      !part || part.startsWith(".") || Array.from(part).some(char => char.charCodeAt(0) < 32))) {
      throw new Error("Workspace bundles require visible, project-relative paths.");
    }
    const path = input.path.normalize("NFC").toLowerCase();
    if (path === "pulse-lab.json" || paths.has(path)) throw new Error("Duplicate or reserved workspace path: " + input.path + ".");
    if (typeof input.text !== "string" || input.text.includes("\0") || /\p{Surrogate}/u.test(input.text) ||
        utf8.encode(input.text).byteLength > 2 * 1024 * 1024 ||
        typeof input.revision !== "string" || !/^[a-f0-9]{64}$/.test(input.revision)) {
      throw new Error("Invalid workspace file or revision: " + input.path + ".");
    }
    paths.add(path);
  }
  for (const path of paths) {
    for (let separator = path.indexOf("/"); separator !== -1; separator = path.indexOf("/", separator + 1)) {
      if (paths.has(path.slice(0, separator))) throw new Error("A workspace file conflicts with a folder of the same name.");
    }
  }
  if (bundle.default_recipe !== undefined &&
      (typeof bundle.default_recipe !== "string" || !bundle.default_recipe.endsWith(".lab.json") ||
        !bundle.files.some(input => input.path === bundle.default_recipe))) {
    throw new Error("The default experiment is missing from the workspace bundle.");
  }
  return bundle as WorkspaceBundle;
}

export async function workspaceBundleFromFile(file: File) {
  if (file.size > workspaceTransferLimit) throw new Error("Workspace bundles can contain at most 4 MiB.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  let data: unknown;
  try { data = JSON.parse(text); }
  catch { throw new Error("Choose a readable Pulse Lab workspace JSON bundle."); }
  return readWorkspaceBundle(data);
}
