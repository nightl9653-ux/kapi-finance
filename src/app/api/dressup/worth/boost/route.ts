import { NextResponse } from "next/server";

import { billingRequestOrigin } from "@/lib/billing-request";
import { isAllowedDressupOrigin } from "@/lib/dressup-origins";
import {
  allowWorthBoostTrial,
  createDressupWorthCheckout,
  dressupWorthBoostSummary,
  grantDressupWorthBoost,
  isDressupWorthCheckoutConfigured,
  isDressupWorthFreeTrialEnabled,
  parseDressupReturnOrigin,
  parseWorthBoostUnits,
} from "@/lib/dressup-worth-boost";
import { parseDressupFigureId, parseWorthBaseNeed } from "@/lib/dressup-worth";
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
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

export async function GET(req: Request) {
  return NextResponse.json(
    { ok: true, ...dressupWorthBoostSummary() },
    { status: 200, headers: corsHeaders(req) },
  );
}

type BoostBody = {
  figure_id?: string;
  base_need?: number | string;
  units?: number | string;
  return_origin?: string;
  email?: string;
};

export async function POST(req: Request) {
  const headers = corsHeaders(req);
  const origin = req.headers.get("origin")?.trim() ?? "";
  if (origin && !isAllowedDressupOrigin(origin)) {
    return NextResponse.json({ ok: false, error: "origin_not_allowed" }, { status: 403, headers });
  }

  let body: BoostBody;
  try {
    body = (await req.json()) as BoostBody;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400, headers });
  }

  const figureId = parseDressupFigureId(body.figure_id);
  const baseNeed = parseWorthBaseNeed(body.base_need);
  const units = parseWorthBoostUnits(body.units ?? 1);
  if (!figureId) {
    return NextResponse.json({ ok: false, error: "invalid_figure" }, { status: 400, headers });
  }
  if (baseNeed == null) {
    return NextResponse.json({ ok: false, error: "invalid_base_need" }, { status: 400, headers });
  }
  if (!units) {
    return NextResponse.json({ ok: false, error: "invalid_units" }, { status: 400, headers });
  }

  if (isDressupWorthCheckoutConfigured()) {
    const result = await createDressupWorthCheckout({
      figureId,
      baseNeed,
      units,
      kapiOrigin: billingRequestOrigin(req),
      returnOrigin: parseDressupReturnOrigin(body.return_origin) ?? origin,
      payerEmail: body.email,
    });
    if (!result.ok) {
      const status = result.error === "checkout_not_configured" ? 503 : 400;
      return NextResponse.json({ ok: false, error: result.error }, { status, headers });
    }
    return NextResponse.json(result, { status: 200, headers });
  }

  if (!isDressupWorthFreeTrialEnabled()) {
    return NextResponse.json(
      { ok: false, error: "checkout_not_configured" },
      { status: 503, headers },
    );
  }

  if (!allowWorthBoostTrial(clientIp(req))) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429, headers });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "supabase_not_configured" },
      { status: 503, headers },
    );
  }

  try {
    const result = await grantDressupWorthBoost({
      admin,
      figureId,
      baseNeed,
      units,
      provider: "trial",
      externalOrderId: `trial:${figureId}:${units}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    });
    if (!result.ok) {
      const status =
        result.error === "already_max"
          ? 409
          : result.error === "no_demote_candidate"
            ? 409
            : 400;
      return NextResponse.json({ ok: false, error: result.error }, { status, headers });
    }
    return NextResponse.json(
      {
        ok: true,
        trial: true,
        worth: result.worth,
        from: result.from,
        to: result.to,
        units: result.units,
        demoted_figure_id: result.demotedFigureId,
        demoted_figure_ids: result.demotedFigureIds,
        amount_usd: 0,
      },
      { status: 200, headers },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "boost_failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500, headers });
  }
}
