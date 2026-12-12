export type MarketRiskInput = {
  score: number;
  liquidityUsd: number;
  ageHours: number | null;
  volume1hUsd: number;
  buys1h: number;
  sells1h: number;
  riskFlags: string[];
};
export type SecurityRiskInput = {
  score: number | null;
  mintAuthority: "revoked" | "active" | "unknown";
  freezeAuthority: "revoked" | "active" | "unknown";
  topTenHolderPct: number | null;
  lpLockedPct: number | null;
  risks: { name: string; level: string; description?: string }[];
};
export type CombinedRisk = {
  score: number;
  grade: "Lower observed risk" | "Caution" | "High risk" | "Very high risk";
  securityScore: number;
  warnings: string[];
  passesAutoAlert: boolean;
};

const clamp = (n: number) => Math.max(0, Math.min(100, n));

export function assessCombinedRisk(market: MarketRiskInput, security: SecurityRiskInput): CombinedRisk {
  let securityScore = security.score === null ? 55 : clamp(100 - security.score);
  const warnings = [...market.riskFlags];

  if (security.mintAuthority === "active") { securityScore -= 25; warnings.push("Mint authority is active"); }
  else if (security.mintAuthority === "unknown") { securityScore -= 10; warnings.push("Mint authority unknown"); }
  if (security.freezeAuthority === "active") { securityScore -= 25; warnings.push("Freeze authority is active"); }
  else if (security.freezeAuthority === "unknown") { securityScore -= 10; warnings.push("Freeze authority unknown"); }

  if (security.topTenHolderPct === null) { securityScore -= 10; warnings.push("Top-holder concentration unavailable"); }
  else if (security.topTenHolderPct > 50) { securityScore -= 25; warnings.push("High concentration: top 10 hold over 50%"); }
  else if (security.topTenHolderPct > 35) { securityScore -= 12; warnings.push("Elevated concentration: top 10 hold over 35%"); }

  if (security.lpLockedPct === null) { securityScore -= 10; warnings.push("LP lock data unavailable"); }
  else if (security.lpLockedPct < 50) { securityScore -= 25; warnings.push("Less than 50% LP reported locked"); }
  else if (security.lpLockedPct < 90) { securityScore -= 15; warnings.push("Less than 90% LP reported locked"); }

  for (const risk of security.risks) {
    const level = risk.level.toLowerCase();
    if (level === "danger" || level === "critical") {
      securityScore -= 25;
      warnings.push("RugCheck " + level + ": " + risk.name);
    } else if (level === "warn" || level === "warning" || level === "high") {
      securityScore -= 12;
      warnings.push("RugCheck warning: " + risk.name);
    }
  }

  securityScore = clamp(securityScore);
  const score = Math.round(clamp(market.score * 0.4 + securityScore * 0.6));
  const grade = score >= 80 ? "Lower observed risk" : score >= 65 ? "Caution" : score >= 45 ? "High risk" : "Very high risk";

  const manipulation = market.riskFlags.some(flag =>
    /unusually high volume\/liquidity|possible wash|large trades with few|sharp price spike/i.test(flag)
  );
  const passesAutoAlert =
    score >= 75 &&
    market.liquidityUsd >= 25000 &&
    market.ageHours !== null && market.ageHours >= 0 && market.ageHours <= 24 &&
    security.mintAuthority === "revoked" &&
    security.freezeAuthority === "revoked" &&
    security.topTenHolderPct !== null && security.topTenHolderPct <= 35 &&
    security.lpLockedPct !== null && security.lpLockedPct >= 90 &&
    !security.risks.some(r => ["danger", "critical", "warn", "warning", "high"].includes(r.level.toLowerCase())) &&
    !manipulation;

  return { score, grade, securityScore, warnings: [...new Set(warnings)], passesAutoAlert };
}
