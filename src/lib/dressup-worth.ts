import type { SupabaseClient } from "@supabase/supabase-js";

/** 与宅宴 seatWorth 对齐：固定档位 */
export const WORTH_LADDER = [45, 55, 65, 75, 85, 95, 105] as const;
export type WorthScore = (typeof WORTH_LADDER)[number];

export function isWorthScore(n: number): n is WorthScore {
  return (WORTH_LADDER as readonly number[]).includes(n);
}

export type WorthMap = Record<string, number>;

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

/** 全量覆盖写入（砸钱占位时用）；首版只读可不调用 */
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
