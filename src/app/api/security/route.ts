import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

type AnyRecord = Record<string, unknown>;
const record = (value: unknown): AnyRecord => value && typeof value === "object" ? value as AnyRecord : {};
const numberOrNull = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};
const authorityState = (value: unknown): "revoked" | "active" | "unknown" => {
  if (value === null || value === "") return "revoked";
  if (typeof value === "string" && value.length > 20) return "active";
  return "unknown";
};

export async function GET(request: NextRequest) {
  const mint = request.nextUrl.searchParams.get("mint")?.trim() ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) {
    return NextResponse.json({ error: "Enter a valid Solana mint address." }, { status: 400 });
  }

  try {
    const response = await fetch(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report`, {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
      headers: { Accept: "application/json" },
    });
    if (response.status === 429) {
      return NextResponse.json({ error: "The security provider is rate-limiting requests. Wait a moment and try again." }, { status: 429 });
    }
    if (!response.ok) {
      return NextResponse.json({ error: response.status === 404 ? "No security report is available for this mint yet." : `Security provider returned HTTP ${response.status}. Try again later.` }, { status: 502 });
    }

    const data = record(await response.json());
    const token = record(data.token);
    const risks = Array.isArray(data.risks) ? data.risks.map(item => {
      const risk = record(item);
      return {
        name: typeof risk.name === "string" ? risk.name : "Reported risk",
        level: typeof risk.level === "string" ? risk.level : "unknown",
        description: typeof risk.description === "string" ? risk.description : "",
        value: typeof risk.value === "string" || typeof risk.value === "number" ? String(risk.value) : "",
      };
    }) : [];
    const holders = Array.isArray(data.topHolders) ? data.topHolders.map(record) : [];
    const topTenPct = holders.length
      ? holders.slice(0, 10).reduce((sum, holder) => sum + (numberOrNull(holder.pct) ?? 0), 0)
      : null;
    const markets = Array.isArray(data.markets) ? data.markets.map(record) : [];
    const lpPercentages = markets.map(market => {
      const lp = record(market.lp);
      return numberOrNull(lp.lpLockedPct);
    }).filter((n): n is number => n !== null);
    const lpLockedPct = lpPercentages.length ? Math.max(...lpPercentages) : null;
    const score = numberOrNull(data.score_normalised) ?? numberOrNull(data.score);

    return NextResponse.json({
      mint,
      checkedAt: new Date().toISOString(),
      provider: "RugCheck",
      score,
      mintAuthority: authorityState(token.mintAuthority),
      freezeAuthority: authorityState(token.freezeAuthority),
      topTenHolderPct: topTenPct,
      lpLockedPct,
      holderCount: numberOrNull(data.totalHolders),
      risks,
      dataAvailability: {
        authorities: authorityState(token.mintAuthority) !== "unknown" && authorityState(token.freezeAuthority) !== "unknown",
        holders: topTenPct !== null,
        liquidityLock: lpLockedPct !== null,
      },
      note: "Provider-reported public data only. Missing fields are unknown, not passes. This is not a complete audit or guarantee against scams.",
    });
  } catch {
    return NextResponse.json({ error: "Could not reach the token security provider. Try again later." }, { status: 502 });
  }
}
