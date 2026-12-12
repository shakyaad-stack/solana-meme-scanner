import { NextResponse } from "next/server";
import { assessCombinedRisk, type MarketRiskInput, type SecurityRiskInput } from "@/lib/risk";

export const runtime = "nodejs";
export const maxDuration = 60;

type Token = MarketRiskInput & {
  address: string;
  name: string;
  symbol: string;
  priceUsd: number;
  pairUrl: string;
  volume1hUsd: number;
  buys1h: number;
  sells1h: number;
};

type SecurityReport = SecurityRiskInput & {
  mint: string;
  checkedAt: string;
  provider: string;
  holderCount: number | null;
  lpLockedPct: number | null;
  topTenHolderPct: number | null;
  mintAuthority: "revoked" | "active" | "unknown";
  freezeAuthority: "revoked" | "active" | "unknown";
  note: string;
};

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const origin = process.env.VERCEL_URL ? "https://" + process.env.VERCEL_URL : new URL(request.url).origin;
  try {
    const scanResponse = await fetch(origin + "/api/scanner", { cache: "no-store", signal: AbortSignal.timeout(20000) });
    if (!scanResponse.ok) throw new Error("Scanner endpoint unavailable.");
    const scanData = await scanResponse.json() as { tokens?: Token[] };
    const candidates = (scanData.tokens ?? [])
      .filter(token => token.liquidityUsd >= 25000 && token.score >= 55 &&
        token.ageHours !== null && token.ageHours >= 0 && token.ageHours <= 24)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    const checked = await Promise.all(candidates.map(async token => {
      try {
        const response = await fetch(origin + "/api/security?mint=" + encodeURIComponent(token.address), {
          cache: "no-store", signal: AbortSignal.timeout(16000)
        });
        if (!response.ok) return null;
        const report = await response.json() as SecurityReport;
        const combined = assessCombinedRisk(token, report);
        return { token, report, combined };
      } catch { return null; }
    }));

    const eligible = checked.filter((item): item is NonNullable<typeof item> => item !== null && item.combined.passesAutoAlert).slice(0, 5);
    let sent = 0;
    for (const item of eligible) {
      const response = await fetch(origin + "/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...item.token, securityReport: item.report, combinedRisk: item.combined })
      });
      if (response.ok) sent += 1;
    }

    return NextResponse.json({
      ok: true,
      scanned: candidates.length,
      securityReportsReceived: checked.filter(Boolean).length,
      eligible: eligible.length,
      telegramAlertsSent: sent,
      schedule: "Daily on Vercel Hobby. Only tokens with pair age <=24h are considered."
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Scheduled scan failed." }, { status: 502 });
  }
}
