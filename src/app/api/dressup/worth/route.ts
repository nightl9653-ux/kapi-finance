import { NextResponse } from "next/server";

import { isAllowedDressupOrigin } from "@/lib/dressup-origins";
import { readDressupWorth } from "@/lib/dressup-worth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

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
    "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
    Vary: "Origin",
  };
}

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

/** 宅宴全服身价只读。库空时返回 {}，宅宴端用默认档合并。 */
export async function GET(req: Request) {
  const headers = corsHeaders(req);
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "supabase_not_configured", worth: {} },
      { status: 503, headers },
    );
  }

  try {
    const { worth, updatedAt } = await readDressupWorth(admin);
    return NextResponse.json(
      { ok: true, worth, updatedAt, ladder: [45, 55, 65, 75, 85, 95, 105] },
      { status: 200, headers },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "read_failed";
    return NextResponse.json(
      { ok: false, error: message, worth: {} },
      { status: 500, headers },
    );
  }
}
