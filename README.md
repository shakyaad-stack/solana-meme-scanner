# Solana Meme Scanner — early opportunity hunter

A Solana token research dashboard with multi-feed discovery, an early-opportunity heuristic, separate RugCheck risk analysis, Telegram shortlists, and browser-local paper trading.

## Early-launch discovery

The scanner combines five public DexScreener discovery feeds:
- Latest token profiles
- Community takeovers
- Latest paid boosts
- Most actively boosted tokens
- Latest ads

It deduplicates token mints across those feeds, fetches Solana pair data, and ranks up to 40 candidates by a speculative opportunity score. The score considers pair age, liquidity range, 1-hour volume relative to liquidity, transaction count, buy/sell imbalance and 1-hour price movement.

**Paid boosts and ads are displayed as warnings and do not add to the opportunity score.** Buy/sell transaction counts are not unique-wallet counts. A high opportunity score is not a prediction of future returns.

## Separate risk analysis

The existing market screen and on-demand RugCheck report remain separate from the opportunity score. RugCheck includes provider score, mint/freeze authorities, top-holder concentration, LP lock data and provider risk entries where available. Missing fields are unknown, not passes. Heuristic signals cannot establish whether a token is sellable or free from coordinated wallets, bundled trades, insider allocations, Token-2022 extensions or future rug pulls.

## Daily Telegram shortlist

The protected daily Vercel Cron job now:
- Scans the combined discovery feeds.
- Shortlists up to three candidates with at least US$5,000 liquidity, pair age no more than 72 hours, and opportunity score at least 45.
- Attempts an on-demand RugCheck report for each.
- Sends each candidate to Telegram with opportunity signals and separate risk warnings. If RugCheck is unavailable, the alert explicitly says to check security manually.
- Does not require candidates to pass the old strict safety filter; high-risk candidates can appear, with their warnings.

The job runs once daily at 17:00 UTC (approximately 4:00 am Melbourne during daylight saving; Vercel Hobby may start it any time within that hour). This is not continuous monitoring. Feed deduplication applies within each scan, but persistent cross-day alert suppression is not configured because no external database/KV store is connected.

## Environment variables

Set these server-side Vercel environment variables:
- \`TELEGRAM_BOT_TOKEN\`
- \`TELEGRAM_CHAT_ID\`
- \`CRON_SECRET\`

Never commit real secrets or expose them in frontend code, GitHub, screenshots, or chat. The cron route requires \`Authorization: Bearer <CRON_SECRET>\`.

## Paper trading and limitations

Paper positions are stored only in the current browser's local storage. The simulation uses a fixed US$25 notional amount and does not model fees, slippage, failed transactions or execution latency.

This is an educational research screener, **not a token audit, trading bot or investment recommendation**. DexScreener and RugCheck data may be delayed, incomplete, rate-limited or incorrect. The opportunity score is a heuristic and cannot guarantee that a token can be sold or will rise.

**No wallet connection, private key, seed phrase, swap, or live order is used.**


## Independent AI paper portfolio

The dashboard includes a separate AI paper portfolio, isolated from the user's manual paper positions. It seeds the initial Koji research position at the observed entry price of US$0.00003774 with US$25 notional, a +20% take-profit threshold and a -15% stop-loss threshold. The simulated portfolio starts with US$100 of paper capital.

The portfolio records open and closed trades in this browser's local storage, shows mark-to-market P&L and closed-trade results, and applies an estimated 1% round-trip cost to reported net P&L. It refreshes token prices only when the dashboard scan is refreshed. Exit thresholds are checked against the latest returned price at scan time; this is not continuous monitoring and cannot guarantee a fill at the threshold. Data is not synced across browsers or devices. No real order, wallet connection or transaction signing is used.

## Local development

Requirements: Node.js 20+ and npm.

\`\`\`bash
npm install
cp .env.example .env.local
npm run dev
\`\`\`

Open http://localhost:3000. Add the three server-side values to \`.env.local\` if testing Telegram and the protected cron route locally.

## API routes

- \`GET /api/scanner\` — multi-feed Solana discovery and opportunity ranking.
- \`GET /api/security?mint=<address>\` — on-demand RugCheck report.
- \`POST /api/telegram\` — sends a manual research alert or candidate shortlist item.
- \`GET /api/cron/alerts\` — protected daily top-three scan; requires the CRON_SECRET bearer header.
