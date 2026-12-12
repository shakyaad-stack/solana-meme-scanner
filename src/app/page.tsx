"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { assessCombinedRisk } from "@/lib/risk";

type Token = {
  address: string; name: string; symbol: string; priceUsd: number;
  liquidityUsd: number; marketCapUsd: number | null; ageHours: number | null;
  buys1h: number; sells1h: number; volume1hUsd: number; volumeLiquidityRatio?: number | null;
  txCount1h?: number; averageTradeUsd1h?: number | null; change1h: number | null;
  score: number; opportunityScore: number; opportunityReasons: string[]; opportunityWarnings: string[]; discoverySources: string[]; paidPromotion: boolean; riskFlags: string[]; pairUrl: string; dex: string;
};
type SecurityReport = {
  mint: string; checkedAt: string; provider: string; score: number | null;
  mintAuthority: "revoked" | "active" | "unknown";
  freezeAuthority: "revoked" | "active" | "unknown";
  topTenHolderPct: number | null; lpLockedPct: number | null; holderCount: number | null;
  risks: { name: string; level: string; description: string; value: string }[];
  dataAvailability: { authorities: boolean; holders: boolean; liquidityLock: boolean };
  note: string;
};
type Position = {
  id: string; address: string; name: string; symbol: string;
  entryPrice: number; currentPrice: number; amountUsd: number; openedAt: string;
};
type AIPosition = Position & { strategy: string; takeProfitPct: number; stopLossPct: number; lastUpdatedAt: string };
type AIClosedTrade = AIPosition & { exitPrice: number; closedAt: string; exitReason: string; grossPnl: number; netPnl: number };

const money = (value: number) => value >= 1000 ? "$" + value.toLocaleString("en-AU", { maximumFractionDigits: 0 }) : "$" + value.toLocaleString("en-AU", { maximumFractionDigits: 4 });
const shortAddress = (value: string) => value.slice(0, 5) + "…" + value.slice(-5);
const tokenPrice = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return "Unavailable";
  return "$" + value.toLocaleString("en-AU", { maximumSignificantDigits: 8, useGrouping: false });
};
const AI_STORAGE_KEY = "solana-ai-paper-portfolio-v1";
const KOJI_MINT = "24DAbYi94FaFHLHk4JQpD6oGpTRh1Gs6X3WBuRWQpump";
const initialAIPosition: AIPosition = {
  id: "ai-koji-20261212-233016",
  address: KOJI_MINT,
  name: "Koji",
  symbol: "KOJI",
  entryPrice: 0.00003774,
  currentPrice: 0.00003774,
  amountUsd: 25,
  openedAt: "2026-12-12T23:30:16.575Z",
  strategy: "AI early-launch selection",
  takeProfitPct: 20,
  stopLossPct: -15,
  lastUpdatedAt: "2026-12-12T23:30:16.575Z"
};

export default function Home() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [positionsLoaded, setPositionsLoaded] = useState(false);
  const [aiPositions, setAiPositions] = useState<AIPosition[]>([]);
  const [aiClosedTrades, setAiClosedTrades] = useState<AIClosedTrade[]>([]);
  const [aiPortfolioLoaded, setAiPortfolioLoaded] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [alerting, setAlerting] = useState("");
  const [notice, setNotice] = useState("");
  const [minimumLiquidity, setMinimumLiquidity] = useState("5000");
  const [securityReports, setSecurityReports] = useState<Record<string, SecurityReport>>({});
  const [securityLoading, setSecurityLoading] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("solana-paper-positions-v1");
      if (saved) setPositions(JSON.parse(saved) as Position[]);
    } catch { /* ignore invalid local browser data */ }
    finally { setPositionsLoaded(true); }
  }, []);

  useEffect(() => {
    if (positionsLoaded) localStorage.setItem("solana-paper-positions-v1", JSON.stringify(positions));
  }, [positions, positionsLoaded]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(AI_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { open?: AIPosition[]; closed?: AIClosedTrade[] };
        setAiPositions(Array.isArray(parsed.open) ? parsed.open : []);
        setAiClosedTrades(Array.isArray(parsed.closed) ? parsed.closed : []);
      } else {
        setAiPositions([initialAIPosition]);
      }
    } catch {
      setAiPositions([initialAIPosition]);
    } finally {
      setAiPortfolioLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (aiPortfolioLoaded) {
      localStorage.setItem(AI_STORAGE_KEY, JSON.stringify({ open: aiPositions, closed: aiClosedTrades }));
    }
  }, [aiPositions, aiClosedTrades, aiPortfolioLoaded]);

  useEffect(() => {
    if (!tokens.length || !aiPortfolioLoaded) return;
    setAiPositions(current => {
      const remaining: AIPosition[] = [];
      const newlyClosed: AIClosedTrade[] = [];
      for (const position of current) {
        const latest = tokens.find(token => token.address === position.address);
        if (!latest || !latest.priceUsd || latest.priceUsd <= 0) {
          remaining.push(position);
          continue;
        }
        const changePct = ((latest.priceUsd / position.entryPrice) - 1) * 100;
        const updated = { ...position, currentPrice: latest.priceUsd, lastUpdatedAt: new Date().toISOString() };
        if (changePct >= position.takeProfitPct || changePct <= position.stopLossPct) {
          const grossPnl = position.amountUsd * (latest.priceUsd / position.entryPrice - 1);
          newlyClosed.push({
            ...updated, exitPrice: latest.priceUsd, closedAt: new Date().toISOString(),
            exitReason: changePct >= position.takeProfitPct ? "Take-profit target reached" : "Stop-loss threshold reached",
            grossPnl, netPnl: grossPnl - position.amountUsd * 0.01
          });
        } else remaining.push(updated);
      }
      if (newlyClosed.length) {
        setAiClosedTrades(previous => [...newlyClosed, ...previous].slice(0, 250));
        setNotice("AI paper trade exit triggered: " + newlyClosed.map(trade => trade.symbol + " (" + trade.exitReason + ")").join(", "));
      }
      return remaining;
    });
  }, [tokens, aiPortfolioLoaded]);

  const scan = useCallback(async () => {
    setLoading(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/scanner", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Scanner request failed.");
      const found = data.tokens as Token[];
      setTokens(found);
      setUpdatedAt(data.updatedAt);
      setPositions(current => current.map(position => {
        const latest = found.find(token => token.address === position.address);
        return latest ? { ...position, currentPrice: latest.priceUsd } : position;
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load tokens.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void scan(); }, [scan]);

  const filteredTokens = useMemo(() => tokens.filter(token => token.liquidityUsd >= Number(minimumLiquidity)), [tokens, minimumLiquidity]);
  const totalInvested = positions.reduce((sum, p) => sum + p.amountUsd, 0);
  const portfolioValue = positions.reduce((sum, p) => sum + p.amountUsd * (p.entryPrice > 0 ? p.currentPrice / p.entryPrice : 1), 0);
  const pnl = portfolioValue - totalInvested;
  const aiOpenValue = aiPositions.reduce((sum, p) => sum + p.amountUsd * (p.entryPrice > 0 ? p.currentPrice / p.entryPrice : 1), 0);
  const aiOpenCost = aiPositions.reduce((sum, p) => sum + p.amountUsd, 0);
  const aiOpenPnlGross = aiOpenValue - aiOpenCost;
  const aiClosedNetPnl = aiClosedTrades.reduce((sum, trade) => sum + trade.netPnl, 0);
  const aiTotalPnl = aiOpenPnlGross + aiClosedNetPnl - aiOpenCost * 0.01;
  const aiCapital = 100;
  const aiAvailable = aiCapital - aiOpenCost;

  function paperBuy(token: Token) {
    if (!token.priceUsd || positions.some(p => p.address === token.address)) return;
    setPositions(current => [...current, {
      id: crypto.randomUUID(), address: token.address, name: token.name, symbol: token.symbol,
      entryPrice: token.priceUsd, currentPrice: token.priceUsd, amountUsd: 25, openedAt: new Date().toISOString()
    }]);
    setNotice(`Paper buy recorded: $25 of ${token.symbol}. No real transaction was made.`);
  }

  function closeAIPosition(position: AIPosition, reason = "Manual AI portfolio close") {
    const grossPnl = position.amountUsd * (position.currentPrice / position.entryPrice - 1);
    const trade: AIClosedTrade = {
      ...position, exitPrice: position.currentPrice, closedAt: new Date().toISOString(),
      exitReason: reason, grossPnl, netPnl: grossPnl - position.amountUsd * 0.01
    };
    setAiPositions(current => current.filter(p => p.id !== position.id));
    setAiClosedTrades(current => [trade, ...current].slice(0, 250));
    setNotice("AI paper position closed. Estimated net result after 1% round-trip costs: " + (trade.netPnl >= 0 ? "+" : "") + money(trade.netPnl));
  }

  function closePosition(position: Position) {
    setPositions(current => current.filter(p => p.id !== position.id));
    const value = position.amountUsd * (position.entryPrice > 0 ? position.currentPrice / position.entryPrice : 1);
    setNotice(`Paper position closed. Simulated result: ${value - position.amountUsd >= 0 ? "+" : ""}${money(value - position.amountUsd)}. No real transaction was made.`);
  }

  async function checkSecurity(token: Token) {
    setSecurityLoading(token.address); setError("");
    try {
      const response = await fetch("/api/security?mint=" + encodeURIComponent(token.address), { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Security check failed.");
      setSecurityReports(current => ({ ...current, [token.address]: data as SecurityReport }));
    } catch (e) { setError(e instanceof Error ? e.message : "Security check failed."); }
    finally { setSecurityLoading(""); }
  }

  async function sendAlert(token: Token) {
    setAlerting(token.address); setNotice(""); setError("");
    try {
      const response = await fetch("/api/telegram", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(token)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Telegram alert failed.");
      setNotice(`Telegram alert sent for ${token.symbol}.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Telegram alert failed."); }
    finally { setAlerting(""); }
  }

  async function sendSecurityAlert(token: Token, report: SecurityReport) {
    setAlerting(token.address); setNotice(""); setError("");
    try {
      const response = await fetch("/api/telegram", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...token, securityReport: report, combinedRisk: assessCombinedRisk(token, report) })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Telegram security alert failed.");
      setNotice(`RugCheck report sent to Telegram for ${token.symbol}.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Telegram security alert failed."); }
    finally { setAlerting(""); }
  }

  return (
    <main className="dashboard">
      <header className="topbar">
        <div className="brand"><div className="brand-mark">S</div><div><div className="eyebrow">SOLANA RESEARCH TOOLS</div><h1>Meme Scanner</h1></div></div>
        <div className="top-actions"><span className="mode-pill"><i /> PAPER MODE ONLY</span><button className="refresh" onClick={scan} disabled={loading}>{loading ? "Scanning…" : "↻ Refresh scan"}</button></div>
      </header>

      <section className="intro">
        <div><p className="eyebrow">EARLY LAUNCH DISCOVERY · SEPARATE RISK CHECKS</p><h2>Find tokens. Check the signals.<br /><em>Practice without risking funds.</em></h2><p className="subtext">Scans new profiles, community takeovers, boosts and ads, then ranks early market activity separately from RugCheck risk. Scores are speculative research signals, not predictions.</p></div>
        <div className="scan-meta"><span className="live-dot" /> {updatedAt ? `Updated ${new Date(updatedAt).toLocaleTimeString()}` : "Waiting for first scan"}<small>Public market data · No wallet connection</small></div>
      </section>

      <section className="stats">
        <article className="stat"><span>Tokens found</span><strong>{tokens.length}</strong><small>Latest Solana profiles</small></article>
        <article className="stat"><span>Paper positions</span><strong>{positions.length}</strong><small>Simulated entries only</small></article>
        <article className="stat"><span>Paper portfolio</span><strong>{money(portfolioValue)}</strong><small>Started with {money(totalInvested)} simulated</small></article>
        <article className="stat"><span>Unrealised P&amp;L</span><strong className={pnl >= 0 ? "positive" : "negative"}>{pnl >= 0 ? "+" : ""}{money(pnl)}</strong><small>Based on latest scan prices</small></article>
      </section>

      {error && <div className="banner error">{error}</div>}
      {notice && <div className="banner success">{notice}</div>}

      <section className="panel">
        <div className="panel-head"><div><p className="eyebrow">MARKET WATCH</p><h3>Early-launch opportunities</h3><p className="panel-note">Ranked by pair age, liquidity range, 1-hour volume/liquidity, buy pressure and momentum. Paid promotion is flagged, never counted as organic demand.</p></div><label className="filter">Min. liquidity<select value={minimumLiquidity} onChange={e => setMinimumLiquidity(e.target.value)}><option value="0">Any</option><option value="5000">$5,000</option><option value="15000">$15,000</option><option value="50000">$50,000</option></select></label></div>
        {loading && tokens.length === 0 ? <div className="empty">Scanning early-launch discovery feeds…</div> : filteredTokens.length === 0 ? <div className="empty">{error ? "Scanner data unavailable. Try refresh." : "No tokens match this liquidity filter right now."}</div> :
          <div className="table-wrap"><table><thead><tr><th>Token</th><th>Opportunity</th><th>Market</th><th>Liquidity</th><th>1h buys / sells</th><th>1h change</th><th>Risk flags</th><th>Security</th><th>Actions</th></tr></thead><tbody>
            {filteredTokens.map(token => <>
            <tr key={token.address}>
              <td><div className="token-name">{token.name}</div><div className="muted">{token.symbol} · {token.dex} · {token.ageHours === null ? "age unknown" : token.ageHours.toFixed(1) + "h"}</div><div className="muted">{token.discoverySources.slice(0, 2).join(" · ")}{token.paidPromotion ? " · PAID PROMO" : ""}</div><a className="address" href={token.pairUrl} target="_blank" rel="noreferrer">{shortAddress(token.address)} ↗</a></td>
              <td><span className={token.opportunityScore >= 70 ? "score good" : token.opportunityScore >= 50 ? "score mid" : "score low"}>{token.opportunityScore}</span><div className="muted">/100</div></td>
              <td><span className={token.score >= 70 ? "score good" : token.score >= 50 ? "score mid" : "score low"}>{token.score}</span></td>
              <td>{money(token.liquidityUsd)}</td>
              <td><span className="positive">{token.buys1h}</span> / <span className="negative">{token.sells1h}</span></td>
              <td className={token.change1h !== null && token.change1h >= 0 ? "positive" : "negative"}>{token.change1h === null ? "—" : `${token.change1h >= 0 ? "+" : ""}${token.change1h.toFixed(1)}%`}</td>
              <td><div className="flags">{token.riskFlags.length ? token.riskFlags.slice(0, 2).map(flag => <span className="flag" key={flag}>{flag}</span>) : <span className="muted">{token.opportunityReasons.slice(0, 2).join(" · ") || "No strong opportunity signals"}</span>}</div></td>
              <td><button className="small-btn" disabled={securityLoading === token.address} onClick={() => checkSecurity(token)}>{securityLoading === token.address ? "Checking…" : securityReports[token.address] ? "Refresh check" : "Check security"}</button></td>
              <td><div className="actions"><button className="small-btn" disabled={positions.some(p => p.address === token.address) || !token.priceUsd} onClick={() => paperBuy(token)}>Paper buy $25</button><button className="icon-btn" title="Send Telegram alert" disabled={alerting === token.address} onClick={() => sendAlert(token)}>{alerting === token.address ? "…" : "↗"}</button></div></td>
            </tr>
{securityReports[token.address] && <tr key={token.address + "-security"}><td colSpan={9}>
  <div className="security-details">
    <strong>RugCheck report</strong>
    {(() => { const combined = assessCombinedRisk(token, securityReports[token.address]); return <><span><b>Combined rating: {combined.score}/100 — {combined.grade}</b> (market 40% + security 60%)</span><span>Security component: {combined.securityScore}/100</span>{combined.warnings.length > 0 && <ul>{combined.warnings.slice(0, 8).map((warning, index) => <li key={"combined-" + index}>⚠️ {warning}</li>)}</ul>}</>; })()}
    <span>Risk score: {securityReports[token.address].score === null ? "Unknown" : securityReports[token.address].score + " (provider scale; lower is better)"}</span>
    <span>Mint authority: {securityReports[token.address].mintAuthority}</span>
    <span>Freeze authority: {securityReports[token.address].freezeAuthority}</span>
    <span>Top 10 holders: {(securityReports[token.address].topTenHolderPct ?? -1) < 0 ? "Unknown" : (securityReports[token.address].topTenHolderPct ?? 0).toFixed(1) + "%"}</span>
    <span>LP locked: {(securityReports[token.address].lpLockedPct ?? -1) < 0 ? "Unknown" : (securityReports[token.address].lpLockedPct ?? 0).toFixed(1) + "%"}</span>
    <span>Holder count: {securityReports[token.address].holderCount ?? "Unknown"}</span>
    {securityReports[token.address].risks.length > 0 ? <ul>{securityReports[token.address].risks.map((risk, index) => <li key={index}><b>{risk.level}: {risk.name}</b>{risk.description ? " — " + risk.description : ""}</li>)}</ul> : <span>No provider risk entries returned. This is not proof of safety.</span>}
    <small>{securityReports[token.address].note} Checked {new Date(securityReports[token.address].checkedAt).toLocaleTimeString()}.</small>
    <small>Market manipulation signals are heuristic alerts (volume/liquidity, one-sided flow, unusually large average trade, and sharp price spikes). They can be false positives and do not prove wash trading.</small>
    <button className="small-btn" disabled={alerting === token.address} onClick={() => sendSecurityAlert(token, securityReports[token.address])}>{alerting === token.address ? "Sending…" : "Send RugCheck report to Telegram"}</button>
  </div>
</td></tr>}
            </>)}
          </tbody></table></div>}
        <p className="footnote">Discovery combines DexScreener latest profiles, community takeovers, boosts and ads. Opportunity score ranks speculative market signals; it is not a forecast. Paid promotion is flagged separately. Feed coverage is incomplete and can miss launches. RugCheck is on-demand and is not a complete audit or proof of sellability.</p>
      </section>

      <section className="panel ai-panel">
        <div className="panel-head">
          <div><p className="eyebrow">INDEPENDENT AI EXPERIMENT</p><h3>AI paper portfolio</h3><p className="panel-note">Separate from your own paper trades. Simulated $100 starting capital, $25 maximum per entry. Koji is the initial test position selected during this session.</p></div>
          <span className="mode-pill"><i /> AI PAPER MODE</span>
        </div>
        <div className="ai-summary">
          <article><span>Starting capital</span><strong>{money(aiCapital)}</strong></article>
          <article><span>Available cash</span><strong>{money(aiAvailable)}</strong></article>
          <article><span>Open positions</span><strong>{aiPositions.length}</strong></article>
          <article><span>AI net P&amp;L*</span><strong className={aiTotalPnl >= 0 ? "positive" : "negative"}>{aiTotalPnl >= 0 ? "+" : ""}{money(aiTotalPnl)}</strong></article>
        </div>
        <div className="ai-caveat">*Unrealised open-position P&amp;L plus realised closed-trade P&amp;L, less a 1% round-trip cost estimate. Price updates only when the dashboard scan refreshes. This is not continuous monitoring.</div>
        {aiPositions.length === 0 ? <div className="empty compact">No open AI positions. Closed trades remain in the history below.</div> :
          <div className="table-wrap"><table><thead><tr><th>Token</th><th>Entry</th><th>Latest</th><th>Position value</th><th>Net P&amp;L est.</th><th>Exit targets</th><th>Action</th></tr></thead><tbody>
            {aiPositions.map(position => {
              const value = position.amountUsd * position.currentPrice / position.entryPrice;
              const gross = value - position.amountUsd;
              const net = gross - position.amountUsd * 0.01;
              const changePct = (position.currentPrice / position.entryPrice - 1) * 100;
              return <tr key={position.id}>
                <td><div className="token-name">{position.name} ({position.symbol})</div><div className="muted">{shortAddress(position.address)}</div><div className="muted">Opened {new Date(position.openedAt).toLocaleString()}</div></td>
                <td>{tokenPrice(position.entryPrice)}</td><td>{tokenPrice(position.currentPrice)}<div className={changePct >= 0 ? "positive" : "negative"}>{changePct >= 0 ? "+" : ""}{changePct.toFixed(2)}%</div></td>
                <td>{money(value)}</td><td className={net >= 0 ? "positive" : "negative"}>{net >= 0 ? "+" : ""}{money(net)}</td>
                <td><span className="positive">TP {position.takeProfitPct}%</span><br/><span className="negative">SL {position.stopLossPct}%</span></td>
                <td><button className="close-btn" onClick={() => closeAIPosition(position)}>Close AI trade</button></td>
              </tr>;
            })}
          </tbody></table></div>}
        <div className="ai-history-head"><strong>AI closed-trade history</strong><span>{aiClosedTrades.length} closed</span></div>
        {aiClosedTrades.length === 0 ? <div className="empty compact">No AI trades closed yet. Exit thresholds are evaluated when a fresh scanner result arrives.</div> :
          <div className="table-wrap"><table><thead><tr><th>Token</th><th>Opened</th><th>Closed</th><th>Entry</th><th>Exit</th><th>Reason</th><th>Net P&amp;L</th></tr></thead><tbody>
            {aiClosedTrades.map(trade => <tr key={trade.id + trade.closedAt}>
              <td><div className="token-name">{trade.symbol}</div></td><td>{new Date(trade.openedAt).toLocaleString()}</td><td>{new Date(trade.closedAt).toLocaleString()}</td>
              <td>{tokenPrice(trade.entryPrice)}</td><td>{tokenPrice(trade.exitPrice)}</td><td>{trade.exitReason}</td>
              <td className={trade.netPnl >= 0 ? "positive" : "negative"}>{trade.netPnl >= 0 ? "+" : ""}{money(trade.netPnl)}</td>
            </tr>)}
          </tbody></table></div>}
        <div className="ai-caveat">The AI portfolio is stored in this browser's local storage. Stop-loss and take-profit checks occur only when a scan refreshes; they cannot guarantee execution at the target price. No live orders or wallet signing are possible.</div>
      </section>

      <section className="panel positions-panel">
        <div className="panel-head"><div><p className="eyebrow">SIMULATED TRADING</p><h3>Your paper positions</h3><p className="panel-note">Each paper buy uses a fixed $25 notional amount. Positions are saved in this browser only.</p></div><span className="mode-pill"><i /> NO REAL ORDERS</span></div>
        {positions.length === 0 ? <div className="empty compact">No paper positions yet. Choose “Paper buy $25” on a token above to test your strategy.</div> :
          <div className="table-wrap"><table><thead><tr><th>Token</th><th>Entry price</th><th>Latest price</th><th>Value</th><th>Simulated P&amp;L</th><th></th></tr></thead><tbody>
            {positions.map(position => {
              const value = position.amountUsd * (position.entryPrice > 0 ? position.currentPrice / position.entryPrice : 1);
              const result = value - position.amountUsd;
              return <tr key={position.id}><td><div className="token-name">{position.name}</div><div className="muted">{position.symbol} · $25 paper entry</div></td><td>{money(position.entryPrice)}</td><td>{money(position.currentPrice)}</td><td>{money(value)}</td><td className={result >= 0 ? "positive" : "negative"}>{result >= 0 ? "+" : ""}{money(result)}</td><td><button className="close-btn" onClick={() => closePosition(position)}>Close paper</button></td></tr>;
            })}
          </tbody></table></div>}
      </section>

      <footer><span>Built for learning and research · Paper trading only</span><span>Never share your seed phrase or private key.</span></footer>
    </main>
  );
}
