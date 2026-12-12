# Solana Meme Scanner — v2 screening

A Solana token research dashboard with DexScreener discovery, RugCheck security reports, combined risk scoring, Telegram research alerts, and browser-local paper trading.

## Screening features

- **Top-holder concentration:** warns above 35% and applies a stronger penalty above 50% for the top 10 holders.
- **Mint/freeze authorities:** active authorities are heavily penalised; unknown values are not treated as safe.
- **Liquidity/volume signals:** flags unusually high 1-hour volume relative to liquidity, one-sided buy/sell flow, unusually large average trades with few transactions, and sharp price spikes on limited liquidity. These are heuristic indicators, not proof of wash trading or manipulation.
- **Combined risk rating:** market screen contributes 40% and RugCheck security contributes 60%. The result is a 0–100 research score with a plain-language grade. A missing or unknown field is penalised; the score is not a probability of success or a safety guarantee.
- **Telegram:** manual market alerts and full security-report alerts remain available.
- **Automatic Telegram screening:** a protected daily scheduled job checks up to six fresh candidates and sends at most five alerts when every strict eligibility condition is met.

## Automatic alert criteria

A token must meet all of the following:
- Pair age is 24 hours or less.
- Liquidity is at least US$25,000.
- Market score is at least 55 and combined score is at least 75.
- Mint and freeze authorities are both revoked.
- Top 10 holders own no more than 35%.
- At least 90% LP is reported locked.
- No high/critical RugCheck risk entries.
- No flagged volume/liquidity, one-sided flow, unusually large average-trade, or sharp-price-spike signal.

The scanner considers only the six highest-ranked fresh market candidates per run and sends at most five Telegram alerts. Tokens that fail any check are not alerted. This can miss launches and can still produce false positives/negatives.

## Scheduling and Vercel Hobby limitation

The Vercel Cron job is configured for **once daily** (17:00 UTC, approximately 4:00 am Melbourne during daylight saving; Vercel Hobby may start it any time within that hour). Hobby cron cannot run every few minutes or hourly. Vercel Cron invokes **Production only**; preview deployments do not run scheduled jobs. The schedule becomes active only after this branch is merged and deployed to Production.

Set these server-side Vercel environment variables:
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`
- `CRON_SECRET` — a long random secret used to protect the scheduled endpoint.

Never commit real secrets or expose them in frontend code, GitHub, screenshots, or chat. The cron route requires `Authorization: Bearer <CRON_SECRET>`.

## Paper trading and limitations

Paper positions are stored only in the current browser's local storage. The simulation uses a fixed US$25 notional amount and does not model fees, slippage, failed transactions, or execution latency.

This is an educational research screener, **not a token audit, trading bot, or investment recommendation**. DexScreener and RugCheck data may be delayed, incomplete, rate-limited, or incorrect. LP lock percentages and holder data are provider-reported. The combined score is a heuristic and does not verify sellability, honeypots, Token-2022 extensions, wallet relationships, bundled trades, insider allocations, or future rug pulls.

**No wallet connection, private key, seed phrase, swap, or live order is used.**

## Local development

Requirements: Node.js 20+ and npm.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. Add the three server-side values to `.env.local` if testing Telegram and the protected cron route locally.

## API routes

- `GET /api/scanner` — latest Solana profiles, market metrics, and manipulation heuristics.
- `GET /api/security?mint=<address>` — on-demand RugCheck report.
- `POST /api/telegram` — sends a manual research alert.
- `GET /api/cron/alerts` — protected scheduled scan; requires the CRON_SECRET bearer header.
