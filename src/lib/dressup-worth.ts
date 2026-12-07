import type { SupabaseClient } from "@supabase/supabase-js";

/** 与宅宴 seatWorth 对齐：固定档位 */
export const WORTH_LADDER = [45, 55, 65, 75, 85, 95, 105] as const;
export type WorthScore = (typeof WORTH_LADDER)[number];

export function isWorthScore(n: number): n is WorthScore {
  return (WORTH_LADDER as readonly number[]).includes(n);
}

export type WorthMap = Record<string, number>;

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

/** 默认身价：领取门槛就近档 */
export function defaultWorth(need: number): WorthScore {
  if (isWorthScore(need)) return need;
  let best: WorthScore = WORTH_LADDER[0];
  let dist = Math.abs(need - best);
  for (const step of WORTH_LADDER) {
    const d = Math.abs(need - step);
    if (d < dist) {
      best = step;
      dist = d;
    }
  }
  return best;
}

export function resolveFigureWorth(map: WorthMap, figureId: string, baseNeed: number): WorthScore {
  const raw = map[figureId];
  if (typeof raw === "number" && isWorthScore(raw)) return raw;
  return defaultWorth(baseNeed);
}

export function nextWorthScore(current: WorthScore): WorthScore | null {
  const i = WORTH_LADDER.indexOf(current);
  if (i < 0 || i >= WORTH_LADDER.length - 1) return null;
  return WORTH_LADDER[i + 1]!;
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

/** 零和抬一档：A 升到上一档，目标档一人掉到 A 的旧档补位 */
export function applyWorthBoostInMemory(
  map: WorthMap,
  figureId: string,
  baseNeed: number,
  demoteCandidate: string | null,
): WorthBoostApply {
  const id = parseDressupFigureId(figureId);
  if (!id) return { ok: false, error: "invalid_figure" };
  const from = resolveFigureWorth(map, id, baseNeed);
  const to = nextWorthScore(from);
  if (!to) return { ok: false, error: "already_max" };

  const demoted = parseDressupFigureId(demoteCandidate);
  if (!demoted || demoted === id) {
    return { ok: false, error: "no_demote_candidate" };
  }

  const next: WorthMap = { ...map };
  next[demoted] = from;
  next[id] = to;
  return { ok: true, worth: next, from, to, demotedFigureId: demoted };
}

export function sanitizeWorthMap(raw: unknown): WorthMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: WorthMap = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof id !== "string" || !id.startsWith("figure-")) continue;
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n) || !isWorthScore(n)) continue;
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
