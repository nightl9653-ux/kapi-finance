import seed from "@/lib/dressup-worth-defaults.json";

type SeedFile = {
  figures?: Record<string, number>;
  needs?: Record<string, number>;
};

const figures = ((seed as SeedFile).figures ?? {}) as Record<string, number>;
const needs = ((seed as SeedFile).needs ?? {}) as Record<string, number>;

/** 可收集女性默认领取门槛 */
export function catalogBaseNeed(figureId: string): number | null {
  const n = needs[figureId];
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export function dressupWorthCatalog(): ReadonlyArray<{ id: string; need: number; seed: number }> {
  return Object.keys(figures).map((id) => ({
    id,
    need: needs[id] ?? 55,
    seed: figures[id]!,
  }));
}
