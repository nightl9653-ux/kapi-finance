import type { SupabaseClient } from "@supabase/supabase-js";

import seed from "@/lib/dressup-worth-defaults.json";

/** 一人一价：25 起、步长 5；开局按领取门槛从低到高排定 */
export const WORTH_MIN = (seed as { min: number }).min ?? 25;
export const WORTH_STEP = (seed as { step: number }).step ?? 5;
export const WORTH_MAX = (seed as { max: number }).max ?? 620;

const seedFigures = ((seed as { figures?: Record<string, number> }).figures ??
  {}) as Record<string, number>;

export type WorthScore = number;
export type WorthMap = Record<string, number>;

export function isWorthScore(n: number): boolean {
  if (!Number.isInteger(n)) return false;
  if (n < WORTH_MIN || n > WORTH_MAX) return false;
  return (n - WORTH_MIN) % WORTH_STEP === 0;
}

export function parseDressupFigureId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  if (!/^figure-[a-z0-9-]+$/i.test(id) || id.length > 96) return null;
  return id;
}

export function parseWorthBaseNeed(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 1 || n > 200) return null;
  return Math.round(n);
}

/** 开局种子身价（每人唯一） */
export function seedWorthOf(figureId: string): WorthScore | null {
  const n = seedFigures[figureId];
  return typeof n === "number" && isWorthScore(n) ? n : null;
}

export function resolveFigureWorth(map: WorthMap, figureId: string, _baseNeed?: number): WorthScore {
  const raw = map[figureId];
  if (typeof raw === "number" && isWorthScore(raw)) return raw;
  const seeded = seedWorthOf(figureId);
  if (seeded != null) return seeded;
  return WORTH_MIN;
}

export function nextWorthScore(current: WorthScore): WorthScore | null {
  if (!isWorthScore(current)) return null;
  const next = current + WORTH_STEP;
  return next <= WORTH_MAX ? next : null;
}

/** 谁正占着某一身价分（表优先，否则种子） */
export function figureAtWorthScore(map: WorthMap, score: WorthScore, excludeId?: string): string | null {
  for (const [id, value] of Object.entries(map)) {
    if (excludeId && id === excludeId) continue;
    if (value === score) return id;
  }
  for (const [id, value] of Object.entries(seedFigures)) {
    if (excludeId && id === excludeId) continue;
    if (map[id] != null) continue;
    if (value === score) return id;
  }
  return null;
}

export type WorthBoostApply =
  | {
      ok: true;
      worth: WorthMap;
      from: WorthScore;
      to: WorthScore;
      demotedFigureId: string;
    }
  | { ok: false; error: "already_max" | "invalid_figure" | "no_demote_candidate" };

/** 邻位互换：A 升一步，原上位 B 落到 A 的旧分 */
export function applyWorthBoostInMemory(
  map: WorthMap,
  figureId: string,
  baseNeed: number,
): WorthBoostApply {
  const id = parseDressupFigureId(figureId);
  if (!id) return { ok: false, error: "invalid_figure" };
  const from = resolveFigureWorth(map, id, baseNeed);
  const to = nextWorthScore(from);
  if (to == null) return { ok: false, error: "already_max" };

  const demoted = figureAtWorthScore(map, to, id);
  if (!demoted) return { ok: false, error: "no_demote_candidate" };

  const next: WorthMap = { ...map };
  // 物化双方，避免只靠种子造成「幽灵位」
  next[demoted] = from;
  next[id] = to;
  return { ok: true, worth: next, from, to, demotedFigureId: demoted };
}

export function sanitizeWorthMap(raw: unknown): WorthMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: WorthMap = {};
  const used = new Set<number>();
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof id !== "string" || !id.startsWith("figure-")) continue;
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n) || !isWorthScore(n)) continue;
    if (used.has(n)) continue;
    used.add(n);
    out[id] = n;
  }
  return out;
}

export async function readDressupWorth(admin: SupabaseClient): Promise<{
  worth: WorthMap;
  updatedAt: string | null;
}> {
  const { data, error } = await admin
    .from("dressup_worth_state")
    .select("worth, updated_at")
    .eq("id", 1)
    .maybeSingle();

  if (error) throw error;
  return {
    worth: sanitizeWorthMap(data?.worth),
    updatedAt: typeof data?.updated_at === "string" ? data.updated_at : null,
  };
}

/** 全量覆盖写入（砸钱占位） */
export async function writeDressupWorth(admin: SupabaseClient, worth: WorthMap) {
  const clean = sanitizeWorthMap(worth);
  const { error } = await admin.from("dressup_worth_state").upsert({
    id: 1,
    worth: clean,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  return clean;
}

export function worthLadderMeta() {
  return {
    min: WORTH_MIN,
    step: WORTH_STEP,
    max: WORTH_MAX,
    unique: true,
  };
}
