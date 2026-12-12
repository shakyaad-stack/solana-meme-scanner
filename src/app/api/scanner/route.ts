import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

type DiscoveryItem = { chainId?: string; tokenAddress?: string };
type Pair = {
  chainId?: string; dexId?: string; url?: string; pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; symbol?: string };
  priceUsd?: string; liquidity?: { usd?: number };
  fdv?: number; marketCap?: number; pairCreatedAt?: number;
  priceChange?: { h1?: number; h24?: number };
  txns?: { h1?: { buys?: number; sells?: number }; h24?: { buys?: number; sells?: number } };
  volume?: { h1?: number; h24?: number };
};

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(9000) });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch { return null; }
}

function scoreOpportunity(input: {
  ageHours: number | null; liquidity: number; volume1h: number; buys: number;
  sells: number; change1h: number | null; sources: string[];
}) {
  let score = 35;
  const reasons: string[] = [];
  const warnings: string[] = [];
  if (input.ageHours !== null && input.ageHours <= 2) { score += 20; reasons.push("Very early pair"); }
  else if (input.ageHours !== null && input.ageHours <= 6) { score += 16; reasons.push("Fresh launch"); }
  else if (input.ageHours !== null && input.ageHours <= 24) { score += 10; reasons.push("Recent launch"); }
  else if (input.ageHours !== null && input.ageHours <= 72) score += 3;
  else { score -= 15; warnings.push("Pair is older than 72 hours or age is unavailable"); }

  if (input.liquidity >= 10000 && input.liquidity <= 75000) { score += 15; reasons.push("Early-stage liquidity range"); }
  else if (input.liquidity >= 5000 && input.liquidity < 10000) { score += 7; warnings.push("Thin liquidity"); }
  else if (input.liquidity > 75000 && input.liquidity <= 150000) score += 7;
  else if (input.liquidity < 5000) { score -= 20; warnings.push("Very low liquidity"); }

  const ratio = input.liquidity > 0 ? input.volume1h / input.liquidity : null;
  if (ratio !== null && ratio >= 0.2 && ratio <= 2) { score += 12; reasons.push("Meaningful volume relative to liquidity"); }
  else if (ratio !== null && ratio >= 0.05 && ratio < 0.2) score += 5;
  else if (ratio !== null && ratio > 3) { score -= 15; warnings.push("Volume is unusually high relative to liquidity"); }
  if (ratio !== null && ratio > 5) { score -= 7; warnings.push("Extreme volume/liquidity ratio"); }

  const txCount = input.buys + input.sells;
  if (txCount >= 15 && txCount <= 100) { score += 10; reasons.push("Active early trading"); }
  else if (txCount >= 5) score += 5;
  else warnings.push("Limited recent transaction sample");

  if (input.buys >= 10 && input.buys > input.sells * 1.3) { score += 12; reasons.push("Buy transactions lead sells"); }
  else if (input.buys > input.sells && txCount >= 8) score += 6;
  else if (input.sells > input.buys * 1.5 && txCount >= 8) { score -= 15; warnings.push("Sell transactions dominate"); }

  if (input.change1h !== null && input.change1h >= 2 && input.change1h <= 30) { score += 8; reasons.push("Positive but not extreme 1h momentum"); }
  else if (input.change1h !== null && input.change1h > 30 && input.change1h <= 60) score += 3;
  else if (input.change1h !== null && input.change1h > 80) { score -= 12; warnings.push("Sharp 1h price spike; chasing may be risky"); }
  else if (input.change1h !== null && input.change1h < -10) { score -= 12; warnings.push("Negative 1h momentum"); }

  if (input.sources.includes("community takeover")) reasons.push("Community takeover discovery feed");
  if (input.sources.includes("paid boost") || input.sources.includes("paid ad")) warnings.push("Paid promotion detected; not evidence of organic demand");
  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons, warnings, volumeLiquidityRatio: ratio };
}

export async function GET() {
  const feedDefinitions = [
    ["latest profile", "https://api.dexscreener.com/token-profiles/latest/v1"],
    ["community takeover", "https://api.dexscreener.com/community-takeovers/latest/v1"],
    ["paid boost", "https://api.dexscreener.com/token-boosts/latest/v1"],
    ["top boosted", "https://api.dexscreener.com/token-boosts/top/v1"],
    ["paid ad", "https://api.dexscreener.com/ads/latest/v1"],
  ] as const;
  const feeds = await Promise.all(feedDefinitions.map(async ([source, url]) => ({
    source, items: await getJson<DiscoveryItem[]>(url)
  })));
  if (feeds.every(feed => !Array.isArray(feed.items))) {
    return NextResponse.json({ error: "DexScreener discovery feeds are temporarily unavailable. Try again shortly." }, { status: 502 });
  }

  const sourcesByMint = new Map<string, Set<string>>();
  for (const feed of feeds) {
    for (const item of Array.isArray(feed.items) ? feed.items : []) {
      if (item.chainId !== "solana" || !item.tokenAddress) continue;
      if (!sourcesByMint.has(item.tokenAddress)) sourcesByMint.set(item.tokenAddress, new Set());
      sourcesByMint.get(item.tokenAddress)!.add(feed.source);
    }
  }

  const mints = [...sourcesByMint.keys()].slice(0, 48);
  const pairLists = await Promise.all(mints.map(mint =>
    getJson<Pair[]>("https://api.dexscreener.com/token-pairs/v1/solana/" + encodeURIComponent(mint))
  ));

  const tokens = mints.flatMap((mint, index) => {
    const pairs = pairLists[index];
    if (!Array.isArray(pairs) || pairs.length === 0) return [];
    const matching = pairs.filter(pair => pair.chainId === "solana" &&
      (pair.baseToken?.address?.toLowerCase() === mint.toLowerCase() ||
       pair.quoteToken?.address?.toLowerCase() === mint.toLowerCase()));
    const pair = (matching.length ? matching : pairs)
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
    if (!pair?.baseToken?.address) return [];

    const liquidity = pair.liquidity?.usd ?? 0;
    const ageHours = pair.pairCreatedAt ? Math.max(0, (Date.now() - pair.pairCreatedAt) / 3600000) : null;
    const buys = pair.txns?.h1?.buys ?? 0;
    const sells = pair.txns?.h1?.sells ?? 0;
    const volume1h = pair.volume?.h1 ?? 0;
    const txCount = buys + sells;
    const sources = [...(sourcesByMint.get(mint) ?? [])];
    const opportunity = scoreOpportunity({
      ageHours, liquidity, volume1h, buys, sells,
      change1h: pair.priceChange?.h1 ?? null, sources
    });
    const flags: string[] = [...opportunity.warnings];
    if (liquidity < 5000) flags.push("Very low liquidity");
    else if (liquidity < 15000) flags.push("Low liquidity");
    if (ageHours !== null && ageHours < 1) flags.push("Very new pair");
    if (txCount >= 10 && sells > buys * 2) flags.push("Sell pressure");
    if (opportunity.volumeLiquidityRatio !== null && opportunity.volumeLiquidityRatio > 3) flags.push("Unusually high volume/liquidity");
    if (txCount >= 20 && buys >= 15 && sells > 0 && buys / sells > 10) flags.push("Possible one-sided or wash-like flow");
    if (volume1h > 10000 && txCount > 0 && volume1h / txCount > 1500) flags.push("Large trades with few transactions");
    if ((pair.priceChange?.h1 ?? 0) > 100 && liquidity < 50000) flags.push("Sharp price spike on limited liquidity");
    if (!pair.pairCreatedAt) flags.push("Pair age unavailable");

    let score = 50;
    if (liquidity >= 50000) score += 18; else if (liquidity >= 15000) score += 10; else if (liquidity < 5000) score -= 22;
    if (txCount >= 10) score += Math.max(-12, Math.min(12, Math.round(((buys - sells) / txCount) * 12)));
    if (ageHours !== null && ageHours >= 1 && ageHours <= 72) score += 8;
    if (flags.includes("Unusually high volume/liquidity")) score -= 12;
    if (flags.includes("Sell pressure")) score -= 15;
    if (flags.includes("Possible one-sided or wash-like flow")) score -= 12;
    if (flags.includes("Large trades with few transactions")) score -= 8;
    if (flags.includes("Sharp price spike on limited liquidity")) score -= 10;
    score = Math.max(0, Math.min(100, score));

    const isBase = pair.baseToken?.address?.toLowerCase() === mint.toLowerCase();
    return [{
      address: mint,
      name: isBase ? pair.baseToken?.name ?? "Unknown token" : pair.quoteToken?.symbol ?? "Unknown token",
      symbol: isBase ? pair.baseToken?.symbol ?? "???" : pair.quoteToken?.symbol ?? "???",
      priceUsd: Number(pair.priceUsd ?? 0),
      liquidityUsd: liquidity,
      marketCapUsd: pair.marketCap ?? pair.fdv ?? null,
      ageHours,
      buys1h: buys,
      sells1h: sells,
      volume1hUsd: volume1h,
      volumeLiquidityRatio: opportunity.volumeLiquidityRatio,
      txCount1h: txCount,
      averageTradeUsd1h: txCount > 0 ? volume1h / txCount : null,
      change1h: pair.priceChange?.h1 ?? null,
      score,
      opportunityScore: opportunity.score,
      opportunityReasons: opportunity.reasons,
      opportunityWarnings: opportunity.warnings,
      discoverySources: sources,
      paidPromotion: sources.includes("paid boost") || sources.includes("top boosted") || sources.includes("paid ad"),
      riskFlags: [...new Set(flags)],
      pairUrl: pair.url ?? "https://dexscreener.com/solana/" + (pair.pairAddress ?? ""),
      dex: pair.dexId ?? "Unknown DEX",
    }];
  }).sort((a, b) => b.opportunityScore - a.opportunityScore || b.score - a.score).slice(0, 40);

  return NextResponse.json({
    updatedAt: new Date().toISOString(),
    count: tokens.length,
    feeds: feeds.map(feed => ({ source: feed.source, count: Array.isArray(feed.items) ? feed.items.filter(item => item.chainId === "solana").length : 0 })),
    tokens,
    disclaimer: "Opportunity ranking is a speculative heuristic, not a prediction. Paid promotion is not treated as organic demand. Always verify token identity and security data."
  });
}
