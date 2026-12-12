# Solana Meme Scanner — v1

A lightweight Solana token discovery dashboard with basic market-data screening, Telegram research alerts, and browser-local paper trading.

## What v1 does

- Fetches recent Solana token profiles from DexScreener's public API.
- Looks up token pairs and displays liquidity, 1-hour buys/sells, price movement, pair age signals, and a heuristic score.
- Shows basic warning flags (for example, low liquidity or sell pressure).
- Sends a Telegram alert when you press the alert button.
- Lets you simulate fixed $25 paper entries and close them to see a simulated result.
- Stores paper positions in the current browser's local storage.

## Important limitations

This is an early research screener, **not a trading bot, token audit, or investment recommendation**. A score is not a probability of success. The market screener does not itself verify mint/freeze authority, liquidity locks, honeypots, wallet concentration, bundled trading, or insider allocations. The dashboard now offers an on-demand RugCheck report for provider-reported mint/freeze authority, top-holder concentration, LP lock percentage, and listed risk findings. These fields may be unknown or incomplete; the report is not a full audit. DexScreener data may be delayed or incomplete.

Paper positions are saved only in your browser and are not shared across devices. Prices update when you refresh the scan. The paper-trading model ignores fees, slippage, failed transactions, and execution latency, so results are illustrative only.

**No wallet connection, private key, seed phrase, swap, or live order is used.**

## Run locally

Requirements: Node.js 20+ and npm.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

The scanner works without Telegram configuration. To enable alerts, fill in the two server-side values in `.env.local`:

```env
TELEGRAM_BOT_TOKEN=your_bot_token
TELEGRAM_CHAT_ID=your_chat_id
```

To get the chat ID: send a message to your bot, then open `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` in a private browser session and read `message.chat.id` from the response. Keep the bot token private. Do not put it in frontend code, GitHub, screenshots, or chat messages.

## Deploy free on Vercel

1. Import this GitHub repository into Vercel.
2. Select the `scanner-v1` branch.
3. Keep the detected Next.js build settings.
4. Add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` under Project Settings → Environment Variables (optional; scanner works without them).
5. Deploy.

The public market-data endpoints are called server-side by the Next.js API route. Telegram credentials remain server-side environment variables.

## API routes

- `GET /api/scanner` — latest Solana profiles and pair screening.
- `POST /api/telegram` — sends a user-triggered research alert.

## Next sensible improvements

- Expand provider-risk coverage with independent on-chain validation, Token-2022 extension checks, honeypot/sellability simulation, and better holder/LP attribution.
- Add configurable paper position size, stop/target simulation, fees and slippage.
- Add a scheduled server-side scan for automatic Telegram alerts (requires a scheduled job/cron configuration).
- Add rate-limit handling, caching and unit tests.
