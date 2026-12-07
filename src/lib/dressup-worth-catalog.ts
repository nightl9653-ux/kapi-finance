import defaultsJson from "@/lib/dressup-worth-defaults.json";
import { defaultWorth, type WorthMap, type WorthScore } from "@/lib/dressup-worth";

type DefaultsFile = {
  figures: Record<string, number>;
};

const defaults = (defaultsJson as DefaultsFile).figures ?? {};

/** 可收集女性默认领取门槛（与宅宴 seatCollect 对齐） */
export function dressupWorthCatalog(): ReadonlyArray<{ id: string; need: number }> {
  return Object.entries(defaults).map(([id, need]) => ({ id, need }));
}

export function catalogBaseNeed(figureId: string): number | null {
  const n = defaults[figureId];
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/**
 * 在目标档找一人下来补空位。
 * 优先：表里已在该档的人；否则：默认档就在该档的人。
 * 稳定挑选：按 id 排序取第一个。
 */
export function pickDemoteCandidate(
  map: WorthMap,
  targetTier: WorthScore,
  excludeId: string,
): string | null {
  const mapped: string[] = [];
  for (const [id, score] of Object.entries(map)) {
    if (id === excludeId) continue;
    if (score === targetTier) mapped.push(id);
  }
  mapped.sort();
  if (mapped[0]) return mapped[0];

  const fromDefault: string[] = [];
  for (const { id, need } of dressupWorthCatalog()) {
    if (id === excludeId) continue;
    if (map[id] != null) continue; // 已显式占位，上面扫过
    if (defaultWorth(need) === targetTier) fromDefault.push(id);
  }
  fromDefault.sort();
  return fromDefault[0] ?? null;
}
