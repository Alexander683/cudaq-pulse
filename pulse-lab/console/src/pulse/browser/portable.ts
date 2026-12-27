import type { Recipe } from "../../components/sweeps/sweepData";

export interface PortableExperiment {
  format: "cudaq-pulse.lab.experiment/1";
  recipe: Recipe;
  source: string;
  target?: string;
}

export function portableExperiment(value: unknown): PortableExperiment {
  const document = value as Partial<PortableExperiment> | null;
  if (!document || document.format !== "cudaq-pulse.lab.experiment/1" ||
      typeof document.source !== "string" || document.recipe?.routine?.kind !== "mlir" ||
      !document.recipe.name?.trim() || (document.recipe.backend && document.recipe.backend !== "simulator") ||
      (document.target !== undefined && typeof document.target !== "string")) {
    throw new Error("Choose a Pulse Lab experiment bundle containing Pulse MLIR and its simulation recipe.");
  }
  return document as PortableExperiment;
}

export function encodeShare(value: string) {
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > 6000) return undefined;
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeShare(value: string) {
  if (value.length > 8000 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("The Pulse Lab share link is invalid.");
  const decoded = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(decoded, char => char.charCodeAt(0)));
}
