import { NextResponse } from "next/server";

import { isAllowedDressupOrigin } from "@/lib/dressup-origins";
import {
  buildWorthLeaderboard,
  readRecentWorthBoosts,
} from "@/lib/dressup-worth-board";
import { readDressupWorth, worthLadderMeta } from "@/lib/dressup-worth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get("origin")?.trim() ?? "";
  const allow =
    origin && isAllowedDressupOrigin(origin)
      ? origin
      : "https://dressup.919145.xyz";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

/** 全服身价榜 + 最近升降 */
export async function GET(req: Request) {
  const headers = corsHeaders(req);
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "supabase_not_configured", leaderboard: [], recent: [] },
      { status: 503, headers },
    );
  }

  const url = new URL(req.url);
  const top = Number(url.searchParams.get("top") ?? 20);
  const recentLimit = Number(url.searchParams.get("recent") ?? 12);

  try {
    const { worth, updatedAt } = await readDressupWorth(admin);
    const leaderboard = buildWorthLeaderboard(worth, Number.isFinite(top) ? top : 20);
    const recent = await readRecentWorthBoosts(
      admin,
      Number.isFinite(recentLimit) ? recentLimit : 12,
    );
    return NextResponse.json(
      {
        ok: true,
        updatedAt,
        leaderboard,
        recent,
        ...worthLadderMeta(),
      },
      { status: 200, headers },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "board_failed";
    return NextResponse.json(
      { ok: false, error: message, leaderboard: [], recent: [] },
      { status: 500, headers },
    );
  }
}
