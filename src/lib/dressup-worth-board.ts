import type { SupabaseClient } from "@supabase/supabase-js";

import seed from "@/lib/dressup-worth-defaults.json";
import {
  WORTH_STEP,
  isWorthScore,
  resolveFigureWorth,
  type WorthMap,
  type WorthScore,
} from "@/lib/dressup-worth";

const seedFigures = ((seed as { figures?: Record<string, number> }).figures ??
  {}) as Record<string, number>;

export type WorthBoardRow = {
  figure_id: string;
  score: WorthScore;
  rank: number;
};

export type WorthRecentRow = {
  figure_id: string;
  from_score: number;
  to_score: number;
  demoted_figure_id: string | null;
  units: number;
  created_at: string;
};

/** 合并种子 + 覆盖表，按身价降序取前 limit 名 */
export function buildWorthLeaderboard(map: WorthMap, limit = 20): WorthBoardRow[] {
  const rows: Array<{ figure_id: string; score: WorthScore }> = [];
  for (const id of Object.keys(seedFigures)) {
    rows.push({ figure_id: id, score: resolveFigureWorth(map, id) });
  }
  // 覆盖表里可能有种子外 id（极少）；一并纳入
  for (const id of Object.keys(map)) {
    if (seedFigures[id] != null) continue;
    const score = map[id];
    if (typeof score === "number" && isWorthScore(score)) {
      rows.push({ figure_id: id, score });
    }
  }
  rows.sort((a, b) => b.score - a.score || a.figure_id.localeCompare(b.figure_id));
  return rows.slice(0, Math.max(1, Math.min(limit, 50))).map((row, i) => ({
    ...row,
    rank: i + 1,
  }));
}

export async function readRecentWorthBoosts(
  admin: SupabaseClient,
  limit = 12,
): Promise<WorthRecentRow[]> {
  const take = Math.max(1, Math.min(limit, 30));
  const { data, error } = await admin
    .from("dressup_worth_boosts")
    .select("figure_id, from_score, to_score, demoted_figure_id, created_at")
    .order("created_at", { ascending: false })
    .limit(take);

  if (error) {
    // 表未建时不炸榜单
    const text = `${error.message ?? ""} ${error.code ?? ""}`.toLowerCase();
    if (text.includes("does not exist") || error.code === "42P01" || error.code === "PGRST205") {
      return [];
    }
    throw error;
  }

  const out: WorthRecentRow[] = [];
  for (const row of data ?? []) {
    const figureId = typeof row.figure_id === "string" ? row.figure_id : "";
    const from = Number(row.from_score);
    const to = Number(row.to_score);
    if (!figureId || !Number.isFinite(from) || !Number.isFinite(to)) continue;
    const units = Math.max(1, Math.round((to - from) / WORTH_STEP));
    out.push({
      figure_id: figureId,
      from_score: from,
      to_score: to,
      demoted_figure_id:
        typeof row.demoted_figure_id === "string" ? row.demoted_figure_id : null,
      units,
      created_at: typeof row.created_at === "string" ? row.created_at : "",
    });
  }
  return out;
}
