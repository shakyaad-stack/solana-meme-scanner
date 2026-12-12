import { NextResponse } from "next/server";
import { assessCombinedRisk, type MarketRiskInput, type SecurityRiskInput } from "@/lib/risk";

export const runtime = "nodejs";
export const maxDuration = 60;

type Token = MarketRiskInput & {
  address: string; name: string; symbol: string; priceUsd: number; pairUrl: string;
  volume1hUsd: number; buys1h: number; sells1h: number;
  opportunityScore: number; opportunityReasons: string[]; opportunityWarnings: string[];
  discoverySources: string[]; paidPromotion: boolean;
};
type SecurityReport = SecurityRiskInput & {
  mint: string; checkedAt: string; provider: string; holderCount: number | null;
  lpLockedPct: number | null; topTenHolderPct: number | null;
  mintAuthority: "revoked" | "active" | "unknown";
  freezeAuthority: "revoked" | "active" | "unknown"; note: string;
};

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const origin = process.env.VERCEL_URL ? "https://" + process.env.VERCEL_URL : new URL(request.url).origin;
  try {
    const scanResponse = await fetch(origin + "/api/scanner", { cache: "no-store", signal: AbortSignal.timeout(25000) });
    if (!scanResponse.ok) throw new Error("Scanner endpoint unavailable.");
    const scanData = await scanResponse.json() as { tokens?: Token[] };
    const candidates = (scanData.tokens ?? [])
      .filter(token => token.liquidityUsd >= 5000 && token.opportunityScore >= 45 &&
        token.ageHours !== null && token.ageHours >= 0 && token.ageHours <= 72)
      .sort((a, b) => b.opportunityScore - a.opportunityScore)
      .slice(0, 3);

    const checked = await Promise.all(candidates.map(async token => {
      try {
        const response = await fetch(origin + "/api/security?mint=" + encodeURIComponent(token.address), {
          cache: "no-store", signal: AbortSignal.timeout(16000)
        });
        if (!response.ok) return { token, report: null as SecurityReport | null, combined: null };
        const report = await response.json() as SecurityReport;
        return { token, report, combined: assessCombinedRisk(token, report) };
      } catch { return { token, report: null as SecurityReport | null, combined: null }; }
    }));

    let sent = 0;
    for (const item of checked) {
      const response = await fetch(origin + "/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...item.token,
          securityReport: item.report ?? undefined,
          combinedRisk: item.combined ?? undefined,
          alertType: "daily_top_three"
        })
      });
      if (response.ok) sent += 1;
    }
    return NextResponse.json({
      ok: true,
      discovered: scanData.tokens?.length ?? 0,
      shortlisted: candidates.length,
      securityReportsReceived: checked.filter(item => item.report !== null).length,
      telegramAlertsSent: sent,
      note: "Top three early-opportunity candidates are sent with separate security warnings. This is a daily snapshot, not continuous monitoring."
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Scheduled scan failed." }, { status: 502 });
  }
}
