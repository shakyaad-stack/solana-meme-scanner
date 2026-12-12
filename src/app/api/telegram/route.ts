import { NextResponse } from "next/server";

export const runtime = "nodejs";

function escapeHtml(value: string) {
  return value.replace(/[&<>]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]!);
}

export async function POST(request: Request) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!botToken || !chatId) {
    return NextResponse.json({ error: "Telegram is not configured. Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID to your deployment environment." }, { status: 503 });
  }

  let body: {
    name?: string; symbol?: string; address?: string; score?: number; opportunityScore?: number;
    opportunityReasons?: string[]; opportunityWarnings?: string[]; discoverySources?: string[];
    paidPromotion?: boolean; liquidityUsd?: number; ageHours?: number | null;
    volume1hUsd?: number; buys1h?: number; sells1h?: number;
    riskFlags?: string[]; pairUrl?: string; alertType?: string;
    combinedRisk?: { score?: number; grade?: string; securityScore?: number; warnings?: string[] };
    securityReport?: {
      score?: number | null; mintAuthority?: string; freezeAuthority?: string;
      topTenHolderPct?: number | null; lpLockedPct?: number | null; holderCount?: number | null;
      risks?: { name?: string; level?: string; description?: string }[];
      checkedAt?: string; note?: string;
    };
  };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  if (!body.address || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(body.address)) {
    return NextResponse.json({ error: "A valid Solana token address is required." }, { status: 400 });
  }

  const name = escapeHtml(String(body.name ?? "Unknown").slice(0, 60));
  const symbol = escapeHtml(String(body.symbol ?? "???").slice(0, 16));
  const score = Math.max(0, Math.min(100, Number(body.score) || 0));
  const opportunity = Math.max(0, Math.min(100, Number(body.opportunityScore) || 0));
  const liquidity = Math.max(0, Number(body.liquidityUsd) || 0);
  const age = body.ageHours == null ? "Unknown" : body.ageHours.toFixed(1) + "h";
  const flags = Array.isArray(body.riskFlags) ? body.riskFlags.slice(0, 5).map(x => escapeHtml(String(x).slice(0, 80))) : [];
  const reasons = Array.isArray(body.opportunityReasons) ? body.opportunityReasons.slice(0, 4).map(x => escapeHtml(String(x).slice(0, 100))) : [];
  const warnings = Array.isArray(body.opportunityWarnings) ? body.opportunityWarnings.slice(0, 4).map(x => escapeHtml(String(x).slice(0, 100))) : [];
  const sources = Array.isArray(body.discoverySources) ? body.discoverySources.slice(0, 4).map(x => escapeHtml(String(x))) : [];
  const link = body.pairUrl && /^https:\/\/dexscreener\.com\//.test(body.pairUrl) ? body.pairUrl : "https://dexscreener.com/solana";

  const lines = [
    body.alertType === "daily_top_three" ? "🚀 <b>Solana early-launch shortlist — paper mode</b>" : "🔎 <b>Solana scanner — paper mode</b>",
    "<b>" + name + " (" + symbol + ")</b>",
    "Opportunity score: <b>" + opportunity + "/100</b> · Market screen: " + score + "/100",
    "Pair age: " + age + " · Liquidity: $" + Math.round(liquidity).toLocaleString("en-US"),
    "1h buys/sells: " + Math.max(0, Number(body.buys1h) || 0) + "/" + Math.max(0, Number(body.sells1h) || 0) +
      " · Volume: $" + Math.round(Math.max(0, Number(body.volume1hUsd) || 0)).toLocaleString("en-US"),
    sources.length ? "Discovery feeds: " + sources.join(", ") : "Discovery feed: DexScreener",
    body.paidPromotion ? "⚠️ Paid promotion detected; do not treat it as organic demand." : "",
    reasons.length ? "Opportunity signals:\n" + reasons.map(x => "• " + x).join("\n") : "",
    warnings.length ? "Opportunity cautions:\n" + warnings.map(x => "⚠️ " + x).join("\n") : "",
    flags.length ? "Market risk flags:\n" + flags.map(x => "⚠️ " + x).join("\n") : "",
    ...(body.combinedRisk ? [
      "",
      "🧮 <b>Combined risk screen</b>",
      "Combined score: <b>" + Math.max(0, Math.min(100, Number(body.combinedRisk.score) || 0)) +
        "/100</b> — " + escapeHtml(String(body.combinedRisk.grade ?? "Unknown")),
      "Security component: " + Math.max(0, Math.min(100, Number(body.combinedRisk.securityScore) || 0)) + "/100",
      ...(Array.isArray(body.combinedRisk.warnings) && body.combinedRisk.warnings.length
        ? body.combinedRisk.warnings.slice(0, 5).map(w => "⚠️ " + escapeHtml(String(w).slice(0, 100)))
        : ["No additional warnings from available fields."])
    ] : ["🛡️ Security report unavailable at alert time — check manually before any trade."]),
    ...(body.securityReport ? [
      "",
      "🛡️ <b>RugCheck security report</b>",
      "Risk score: " + (body.securityReport.score == null ? "Unknown" : escapeHtml(String(body.securityReport.score)) + " (provider scale; lower is better)"),
      "Mint authority: " + escapeHtml(String(body.securityReport.mintAuthority ?? "unknown")),
      "Freeze authority: " + escapeHtml(String(body.securityReport.freezeAuthority ?? "unknown")),
      "Top 10 holders: " + (body.securityReport.topTenHolderPct == null ? "Unknown" : escapeHtml(body.securityReport.topTenHolderPct.toFixed(1) + "%")),
      "LP locked: " + (body.securityReport.lpLockedPct == null ? "Unknown" : escapeHtml(body.securityReport.lpLockedPct.toFixed(1) + "%")),
      "Holder count: " + (body.securityReport.holderCount == null ? "Unknown" : escapeHtml(String(body.securityReport.holderCount))),
      ...(Array.isArray(body.securityReport.risks) && body.securityReport.risks.length
        ? body.securityReport.risks.slice(0, 4).map(risk => "⚠️ " + escapeHtml(String(risk.level ?? "unknown")) + ": " + escapeHtml(String(risk.name ?? "Reported risk")))
        : ["No provider risk entries returned (not proof of safety)."]),
      "Checked: " + (body.securityReport.checkedAt ? escapeHtml(new Date(body.securityReport.checkedAt).toLocaleString("en-AU", { timeZone: "Australia/Melbourne" })) : "time unavailable"),
      escapeHtml(String(body.securityReport.note ?? "Provider-reported data only; not a complete audit."))
    ] : []),
    link,
    "",
    "Research alert only — no trade was placed."
  ].filter(Boolean);

  let response: Response;
  try {
    response = await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: lines.join("\n"), parse_mode: "HTML", disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return NextResponse.json({ error: "Could not reach Telegram. Please try again in a moment." }, { status: 502 });
  }

  let result: { ok?: boolean; error_code?: number; description?: string };
  try { result = await response.json(); }
  catch { return NextResponse.json({ error: "Telegram returned an unreadable response (HTTP " + response.status + ")." }, { status: 502 }); }
  if (!response.ok || !result.ok) {
    const description = String(result.description ?? "Telegram did not provide an error description.")
      .replaceAll(botToken, "[hidden]").replaceAll(chatId, "[chat id hidden]").slice(0, 240);
    const code = typeof result.error_code === "number" ? " (code " + result.error_code + ")" : "";
    return NextResponse.json({ error: "Telegram says" + code + ": " + description }, { status: 502 });
  }
  return NextResponse.json({ sent: true });
}
