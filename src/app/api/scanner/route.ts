import { NextResponse } from "next/server";

export const runtime = "nodejs";

type Profile = { chainId?: string; tokenAddress?: string; url?: string };
type Pair = {
  chainId?: string; dexId?: string; url?: string; pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { symbol?: string };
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

export async function GET() {
  const profiles = await getJson<Profile[]>("https://api.dexscreener.com/token-profiles/latest/v1");
  if (!Array.isArray(profiles)) {
    return NextResponse.json({ error: "DexScreener is temporarily unavailable. Try again shortly." }, { status: 502 });
  }

  const mints = [...new Set(profiles.filter(p => p.chainId === "solana" && p.tokenAddress).map(p => p.tokenAddress!))].slice(0, 24);
  const batches: Pair[][] = [];
  for (let i = 0; i < mints.length; i += 6) {
    const group = await Promise.all(mints.slice(i, i + 6).map(mint =>
      getJson<Pair[]>(`https://api.dexscreener.com/token-pairs/v1/solana/${encodeURIComponent(mint)}`)
    ));
    batches.push(...group.filter((x): x is Pair[] => Array.isArray(x)));
  }

  const seen = new Set<string>();
  const tokens = batches.flat().filter(pair => {
    const address = pair.baseToken?.address;
    if (!address || seen.has(address) || pair.chainId !== "solana") return false;
    seen.add(address);
    return true;
  }).map(pair => {
    const liquidity = pair.liquidity?.usd ?? 0;
    const ageHours = pair.pairCreatedAt ? Math.max(0, (Date.now() - pair.pairCreatedAt) / 3_600_000) : null;
    const buys = pair.txns?.h1?.buys ?? 0;
    const sells = pair.txns?.h1?.sells ?? 0;
    const volume1h = pair.volume?.h1 ?? 0;
    const flags: string[] = [];
    if (liquidity < 5000) flags.push("Very low liquidity");
    else if (liquidity < 15000) flags.push("Low liquidity");
    if (ageHours !== null && ageHours < 1) flags.push("Very new pair");
    if (ageHours !== null && ageHours > 24 * 14) flags.push("Not a recent launch");
    if (buys + sells >= 10 && sells > buys * 2) flags.push("Sell pressure");
    const txCount = buys + sells;
    const volumeLiquidityRatio = liquidity > 0 ? volume1h / liquidity : null;
    if (volume1h > 0 && liquidity > 0 && volumeLiquidityRatio !== null && volumeLiquidityRatio > 3) flags.push("Unusually high volume/liquidity");
    if (txCount >= 20 && buys >= 15 && sells > 0 && buys / sells > 10) flags.push("Possible one-sided or wash-like flow");
    if (volume1h > 10000 && txCount > 0 && volume1h / txCount > 1500) flags.push("Large trades with few transactions");
    if ((pair.priceChange?.h1 ?? 0) > 100 && liquidity < 50000) flags.push("Sharp price spike on limited liquidity");
    if (!pair.pairCreatedAt) flags.push("Pair age unavailable");

    let score = 50;
    if (liquidity >= 50000) score += 18; else if (liquidity >= 15000) score += 10; else if (liquidity < 5000) score -= 22;
    if (buys + sells >= 10) score += Math.max(-12, Math.min(12, Math.round(((buys - sells) / (buys + sells)) * 12)));
    if (ageHours !== null && ageHours >= 1 && ageHours <= 72) score += 8;
    if (flags.includes("Unusually high volume/liquidity")) score -= 12;
    if (flags.includes("Sell pressure")) score -= 15;
    if (flags.includes("Possible one-sided or wash-like flow")) score -= 12;
    if (flags.includes("Large trades with few transactions")) score -= 8;
    if (flags.includes("Sharp price spike on limited liquidity")) score -= 10;
    score = Math.max(0, Math.min(100, score));

    return {
      address: pair.baseToken?.address ?? "",
      name: pair.baseToken?.name ?? "Unknown token",
      symbol: pair.baseToken?.symbol ?? "???",
      priceUsd: Number(pair.priceUsd ?? 0),
      liquidityUsd: liquidity,
      marketCapUsd: pair.marketCap ?? pair.fdv ?? null,
      ageHours,
      buys1h: buys,
      sells1h: sells,
      volume1hUsd: volume1h,
      volumeLiquidityRatio,
      txCount1h: txCount,
      averageTradeUsd1h: txCount > 0 ? volume1h / txCount : null,
      change1h: pair.priceChange?.h1 ?? null,
      score,
      riskFlags: flags,
      pairUrl: pair.url ?? `https://dexscreener.com/solana/${pair.pairAddress ?? ""}`,
      dex: pair.dexId ?? "Unknown DEX",
    };
  }).sort((a, b) => b.score - a.score).slice(0, 30);

  return NextResponse.json({ updatedAt: new Date().toISOString(), count: tokens.length, tokens, disclaimer: "Screening signals only. This is not an audit, financial advice, or a guarantee against scams." });
}
