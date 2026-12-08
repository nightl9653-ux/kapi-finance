import type { SupabaseClient } from "@supabase/supabase-js";

import { createCreemCheckout, isCreemCheckoutApiConfigured } from "@/lib/creem-checkout";
import { getDressupPublicUrl, isAllowedDressupOrigin } from "@/lib/dressup-origins";
import {
  WORTH_BOOST_MAX_UNITS,
  applyWorthBoostInMemory,
  maxWorthBoostUnits,
  parseDressupFigureId,
  parseWorthBaseNeed,
  parseWorthBoostUnits,
  readDressupWorth,
  resolveFigureWorth,
  worthLadderMeta,
  writeDressupWorth,
  type WorthMap,
  type WorthScore,
} from "@/lib/dressup-worth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** 每升 1 级标价（Creem 商品价应与此一致；多级 = units × 单价） */
export const WORTH_BOOST_PRICE_USD = 1.99;

export { WORTH_BOOST_MAX_UNITS, parseWorthBoostUnits };

export function getDressupWorthBoostProductId(): string | null {
  return process.env.CREEM_PRODUCT_ID_DRESSUP_WORTH?.trim() || null;
}

export function isDressupWorthCheckoutConfigured(): boolean {
  return Boolean(getDressupWorthBoostProductId()) && isCreemCheckoutApiConfigured();
}

/** 仅当显式打开时才允许免费抬档；默认关闭（真收费） */
export function isDressupWorthFreeTrialEnabled(): boolean {
  const raw = process.env.DRESSUP_WORTH_FREE_BOOST?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "on";
}

export function dressupWorthBoostSummary() {
  const checkout = isDressupWorthCheckoutConfigured();
  return {
    price_usd: WORTH_BOOST_PRICE_USD,
    max_units: WORTH_BOOST_MAX_UNITS,
    min_units: 1,
    checkout_configured: checkout,
    free_trial: !checkout && isDressupWorthFreeTrialEnabled(),
    ...worthLadderMeta(),
  };
}

export function parseDressupReturnOrigin(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const origin = new URL(raw.trim()).origin;
    return isAllowedDressupOrigin(origin) ? origin : null;
  } catch {
    return null;
  }
}

export function dressupWorthCheckoutReturnPath(
  figureId: string,
  returnOrigin?: string | null,
): string {
  const u = new URL("/api/billing/checkout-return", "https://placeholder.local");
  u.searchParams.set("dressup_worth", "1");
  u.searchParams.set("figure", figureId);
  if (returnOrigin) u.searchParams.set("return_origin", returnOrigin);
  return `${u.pathname}${u.search}`;
}

export function resolveDressupWorthReturnUrl(
  returnOrigin: string | null | undefined,
  figureId: string | null,
): string {
  const origin = parseDressupReturnOrigin(returnOrigin) ?? getDressupPublicUrl();
  const dest = new URL("/", origin);
  dest.searchParams.set("paid", "1");
  dest.searchParams.set("boost", "1");
  if (figureId) dest.searchParams.set("figure", figureId);
  return dest.href;
}

function isDuplicateOrderError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "23505") return true;
  const text = `${error.message ?? ""}`.toLowerCase();
  return text.includes("duplicate") || text.includes("unique");
}

function isMissingTableError(error: {
  code?: string;
  message?: string;
  details?: string;
} | null): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const text = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return text.includes("does not exist") || text.includes("could not find");
}

async function recordBoost(params: {
  admin: SupabaseClient;
  figureId: string;
  from: WorthScore;
  to: WorthScore;
  demotedFigureId: string;
  provider: string;
  externalOrderId: string;
}): Promise<{ ok: true; duplicate?: boolean } | { ok: false; error: string }> {
  const { error } = await params.admin.from("dressup_worth_boosts").insert({
    figure_id: params.figureId,
    from_score: params.from,
    to_score: params.to,
    demoted_figure_id: params.demotedFigureId,
    provider: params.provider,
    external_order_id: params.externalOrderId,
  });
  if (!error) return { ok: true };
  if (isDuplicateOrderError(error)) return { ok: true, duplicate: true };
  if (isMissingTableError(error)) return { ok: true };
  return { ok: false, error: "record_failed" };
}

export type GrantWorthBoostResult =
  | {
      ok: true;
      worth: WorthMap;
      from: WorthScore;
      to: WorthScore;
      demotedFigureId: string;
      units: number;
      demotedFigureIds: string[];
      duplicate?: boolean;
    }
  | { ok: false; error: string };

/** 付款成功 / 试运行：连升 units 级并落库 */
export async function grantDressupWorthBoost(params: {
  admin: SupabaseClient;
  figureId: string;
  baseNeed: number;
  units?: number;
  provider: string;
  externalOrderId: string;
}): Promise<GrantWorthBoostResult> {
  const figureId = parseDressupFigureId(params.figureId);
  const baseNeed = parseWorthBaseNeed(params.baseNeed);
  const units = parseWorthBoostUnits(params.units ?? 1) ?? 1;
  if (!figureId) return { ok: false, error: "invalid_figure" };
  if (baseNeed == null) return { ok: false, error: "invalid_base_need" };

  const recorded = await params.admin
    .from("dressup_worth_boosts")
    .select("from_score, to_score, demoted_figure_id")
    .eq("external_order_id", params.externalOrderId)
    .maybeSingle();
  if (recorded.data) {
    const { worth } = await readDressupWorth(params.admin);
    const demoted =
      typeof recorded.data.demoted_figure_id === "string"
        ? recorded.data.demoted_figure_id
        : "";
    if (!demoted) return { ok: false, error: "duplicate_incomplete" };
    return {
      ok: true,
      worth,
      from: recorded.data.from_score as WorthScore,
      to: recorded.data.to_score as WorthScore,
      demotedFigureId: demoted,
      units,
      demotedFigureIds: [demoted],
      duplicate: true,
    };
  }

  const { worth: current } = await readDressupWorth(params.admin);
  const applied = applyWorthBoostInMemory(current, figureId, baseNeed, units);
  if (!applied.ok) return { ok: false, error: applied.error };

  const receipt = await recordBoost({
    admin: params.admin,
    figureId,
    from: applied.from,
    to: applied.to,
    demotedFigureId: applied.demotedFigureId,
    provider: params.provider,
    externalOrderId: params.externalOrderId,
  });
  if (!receipt.ok) return { ok: false, error: receipt.error };
  if (receipt.duplicate) {
    const { worth } = await readDressupWorth(params.admin);
    return {
      ok: true,
      worth,
      from: applied.from,
      to: applied.to,
      demotedFigureId: applied.demotedFigureId,
      units: applied.units,
      demotedFigureIds: applied.demotedFigureIds,
      duplicate: true,
    };
  }

  const worth = await writeDressupWorth(params.admin, applied.worth);
  return {
    ok: true,
    worth,
    from: applied.from,
    to: applied.to,
    demotedFigureId: applied.demotedFigureId,
    units: applied.units,
    demotedFigureIds: applied.demotedFigureIds,
  };
}

export async function createDressupWorthCheckout(params: {
  figureId: string;
  baseNeed: number;
  units?: number;
  kapiOrigin: string;
  returnOrigin?: string | null;
  payerEmail?: string | null;
}): Promise<
  | { ok: true; checkout_url: string; figure_id: string; units: number; amount_usd: number }
  | { ok: false; error: string }
> {
  const figureId = parseDressupFigureId(params.figureId);
  const baseNeed = parseWorthBaseNeed(params.baseNeed);
  const requested = parseWorthBoostUnits(params.units ?? 1);
  if (!figureId) return { ok: false, error: "invalid_figure" };
  if (baseNeed == null) return { ok: false, error: "invalid_base_need" };
  if (!requested) return { ok: false, error: "invalid_units" };

  const productId = getDressupWorthBoostProductId();
  if (!productId || !isCreemCheckoutApiConfigured()) {
    return { ok: false, error: "checkout_not_configured" };
  }

  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, error: "supabase_not_configured" };

  // 按当前距顶剩余级数截断，避免「只剩 1 级却付 5 份」
  const { worth } = await readDressupWorth(admin);
  const current = resolveFigureWorth(worth, figureId, baseNeed);
  const room = maxWorthBoostUnits(current);
  if (room < 1) return { ok: false, error: "already_max" };
  const units = Math.min(requested, room);

  const returnOrigin = parseDressupReturnOrigin(params.returnOrigin) ?? getDressupPublicUrl();
  const successUrl = new URL(
    dressupWorthCheckoutReturnPath(figureId, returnOrigin),
    params.kapiOrigin,
  ).href;

  const session = await createCreemCheckout({
    productId,
    units,
    successUrl,
    requestId: `dressup-worth:${figureId}:${units}:${Date.now()}`,
    customerEmail: params.payerEmail?.trim() || undefined,
    metadata: {
      kind: "dressup_worth_boost",
      figure_id: figureId,
      base_need: String(baseNeed),
      units: String(units),
    },
  });

  if (!session.ok) return { ok: false, error: session.error };
  return {
    ok: true,
    checkout_url: session.checkoutUrl,
    figure_id: figureId,
    units,
    amount_usd: Number((WORTH_BOOST_PRICE_USD * units).toFixed(2)),
  };
}

/** 简易 IP 限速（试运行） */
const trialHits = new Map<string, number>();

export function allowWorthBoostTrial(ip: string, minIntervalMs = 8000): boolean {
  const key = ip.trim() || "unknown";
  const now = Date.now();
  const last = trialHits.get(key) ?? 0;
  if (now - last < minIntervalMs) return false;
  trialHits.set(key, now);
  if (trialHits.size > 5000) {
    const cutoff = now - 60_000;
    for (const [k, t] of trialHits) {
      if (t < cutoff) trialHits.delete(k);
    }
  }
  return true;
}
