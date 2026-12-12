# TradePulse Pro — Intelligent Automated Stock Market & Options Trading Platform

TradePulse Pro is a modular, production-oriented Indian stock market analysis, 5-minute candlestick charting, strategy building, backtesting, and paper/authorized options trading platform built with React, TypeScript, Tailwind CSS, Lightweight Charts, Python FastAPI, Pandas/NumPy, SQLAlchemy/PostgreSQL, and WebSockets.

---

## Architecture Overview

```mermaid
flowchart LR
    UI["React + TypeScript + Lightweight Charts"] <-->|REST + WebSocket| API["FastAPI Gateway & Auth"]
    API --> MD["Market Data Engine (Replay / Broker Feed)"]
    MD --> CE["Candlestick Engine (5m IST Aligned)"]
    CE --> TA["Technical Analysis Engine (20+ Indicators & 14 Patterns)"]
    TA --> SE["No-Code Strategy Engine (15 Templates + Custom Rules)"]
    SE --> OPT["Options Analysis & Smart Contract Selector"]
    OPT --> RE["Risk Management Engine (Mandatory Gate)"]
    RE --> OE["Order Execution Engine (Paper Simulator / Broker Adapters)"]
    OE --> PF["Portfolio, Analytics & Trading Journal"]
    API --> BT["Backtesting Engine (Zero Look-Ahead Bias)"]
    OE --> NE["Notification & Alert Engine"]
    API --> DB[("PostgreSQL / SQLite + Alembic")]
    API --> BUS[("Redis Pub/Sub or In-Memory Bus")]
```

---

## Folder Structure

- `backend/app/core/` — Configuration, SQLAlchemy DB, JWT/bcrypt/Fernet security, NSE/BSE IST market hours & holiday calendar, Redis/in-memory pub-sub bus.
- `backend/app/models/` — 23+ relational entities (`users`, `user_preferences`, `broker_connections`, `instruments`, `market_data`, `candlesticks`, `watchlists`, `indicators`, `strategies`, `strategy_versions`, `strategy_conditions`, `trading_signals`, `orders`, `executions`, `positions`, `holdings`, `risk_configurations`, `paper_trading_accounts`, `backtest_results`, `alerts`, `trading_journal`, `audit_logs`, `system_events`).
- `backend/app/engines/` — Separated domain engines (`market_data.py`, `candlestick.py`, `indicators.py`, `options_engine.py`, `strategy_engine.py`, `risk_engine.py`, `broker_adapter.py`, `order_engine.py`, `backtesting.py`, `portfolio_engine.py`, `notification_engine.py`, `assistant_engine.py`).
- `backend/app/workers/` — Backend trading worker executing independently of browser tabs.
- `backend/app/api/` — Modular FastAPI REST and WebSocket endpoints.
- `backend/tests/` — Comprehensive pytest suite.
- `frontend/src/` — React + TypeScript + Tailwind CSS terminal with all 18 sidebar views, EN/TE localization, dark/light themes, and Lightweight Charts.

---

## Quick Start on Windows

### Option 1: One-Click Local Startup
1. Ensure Python 3.11+ and Node.js 20+ are installed.
2. Run `.\start-windows.ps1` from PowerShell.
3. Open `http://localhost:5173` and click **Enter Paper Trading Mode (Demo Account)**.

### Option 2: Manual Startup
Backend:
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
Frontend:
```powershell
cd frontend
npm run dev
```

### Option 3: Docker Compose (PostgreSQL + Redis + Nginx)
```powershell
copy .env.example .env
docker compose up --build
```
Access the app at `http://localhost:3000`.

### Option 4: Deploying to Vercel with PostgreSQL (Neon or Supabase)
Vercel serverless functions do not persist local SQLite files across invocations. Configure a free pooled PostgreSQL database before deploying:
1. Create a free PostgreSQL database in **Neon** (or via Vercel Marketplace → Neon) or **Supabase**.
2. Copy the **pooled** connection string (e.g. `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require`).
3. Convert the scheme prefix from `postgresql://` (or `postgres://`) to `postgresql+psycopg://...` so SQLAlchemy uses `psycopg` v3.
4. In Vercel Dashboard open **Project Settings → Environment Variables**, add `DATABASE_URL` with the `postgresql+psycopg://...` string for both **Production** and **Preview**, then **redeploy**.

---

## Supported Brokers & Live Trading Prerequisites

TradePulse Pro ships in **Paper Trading Mode** with a built-in `SimulatedBrokerAdapter` and clearly labeled **Historical Replay Feed**. Real broker adapters are defined for:
- Zerodha Kite Connect
- Angel One SmartAPI
- Upstox API v2
- DhanHQ API v2
- Fyers API v3

**Live Trading remains disabled by default** (`ALLOW_LIVE_TRADING=false`). Before enabling live execution:
1. Obtain official broker API credentials and complete daily OAuth/2FA authentication.
2. Verify current SEBI and exchange (NSE/BSE) retail algorithmic trading rules (static IP whitelisting, order-rate limits, algo registration/tagging where applicable).
3. Explicitly review and confirm your limits in **Risk Management**.
4. Never store login PINs, passwords, or bypass 2FA/CAPTCHAs.

---

## Security Considerations

- Passwords hashed with `bcrypt` (`12` rounds).
- Required secrets (`JWT_SECRET_KEY` and `ENCRYPTION_KEY`) have no default fallback; non-development deployments fail fast at startup if missing, shorter than 48 characters, or starting with `dev-`.
- Sensitive credentials (broker keys, Telegram bot tokens) encrypted at rest with Fernet (`cryptography`).
- Strict backend isolation between `PAPER` and `LIVE` accounts/orders.
- Rate limiting (`slowapi`) protects `/api/auth/login`, `/api/auth/register`, and `/api/auth/demo-login`.
- Security response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store`).
- Risk Engine gate cannot be bypassed by any strategy.

### Configuring Secrets & Consumer Auth on Vercel
1. Generate strong secrets locally:
   - `python -c "import secrets;print(secrets.token_urlsafe(64))"`
   - `python -c "import secrets;print(secrets.token_urlsafe(48))"`
2. Open Vercel Dashboard → **Project Settings → Environment Variables**.
3. Add `JWT_SECRET_KEY`, `ENCRYPTION_KEY`, and `CRON_SECRET` for both **Production** and **Preview** environments.
4. **(Optional) Enable Continue with Google:**
   - Create an OAuth 2.0 Web Client in Google Cloud Console (`APIs & Services → Credentials`).
   - Add the authorized redirect URI: `https://<your-domain>/api/auth/google/callback` (and `http://127.0.0.1:8000/api/auth/google/callback` for local dev).
   - Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in Vercel Environment Variables.
5. **(Optional) Enable Real Transactional Emails (Verification & Password Reset):**
   - Configure `SMTP_HOST`, `SMTP_PORT` (`587`), `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM`. When unset, `/api/auth/providers` reports `smtp_configured: false` and password/email tokens fall back cleanly to server logs without crashing.
6. Trigger a **redeploy** so the serverless functions pick up the new secrets.

---

## Backup & Recovery

- **SQLite (local dev):** Back up `backend/tradepulse.db` while backend is stopped or via `sqlite3 .backup`.
- **PostgreSQL (Docker/prod):** Run `pg_dump -U tradepulse tradepulse > backup.sql` and restore with `psql -U tradepulse tradepulse < backup.sql`.

---

## Known Limitations & Disclosures

- When external broker/exchange live data feeds are not configured, quotes come from the deterministic **Historical Replay** simulator and are explicitly badged as simulated.
- Theoretical Option Greeks (Delta, Gamma, Theta, Vega) and IV are computed via Black-Scholes-Merton (`r = 6.5%`, continuous compounding, zero dividend) when provider Greeks are unavailable.
- Historical backtests run on historical underlying bars with configurable slippage and brokerage; historical options tick chains are not bundled unless supplied by a connected historical data provider.
- Technical indicators and candlestick patterns are analytical aids, never guaranteed predictors of future price movements.

---

## Live Broker Connection & Multi-User Deployment Architecture

TradePulse Pro operates as a **multi-user trading platform** supporting both approved Partner/Multi-User OAuth flows (where the platform developer does not use a personal trading account) and strictly isolated **Individual Account Connections**:

1. **Persistent Backend Worker & Static IPv4 (Mandatory for Continuous Live Automation):**
   - **Vercel (`vercel.json`)** cleanly hosts the React SPA, REST APIs, and OAuth callbacks (`/api/brokers/callback/*`), backed by **Neon PostgreSQL**.
   - However, under **SEBI Circular `SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013`**, Indian brokers require a **dedicated Static IPv4** and continuous WebSocket/5-minute bar execution for real-money order routing.
   - To run continuous multi-user automated execution without serverless timeouts or dynamic outbound IPs:
     1. Deploy the `backend/` service using `docker-compose.yml` (or `uvicorn app.main:app`) on a persistent cloud VM/VPS in Mumbai (`ap-south-1`) with a reserved **Static IPv4** address.
     2. Point `DATABASE_URL`, `JWT_SECRET_KEY`, `ENCRYPTION_KEY`, and optional `REDIS_URL` to the shared production PostgreSQL/Redis instance.
     3. Point `VITE_API_BASE_URL` (for standalone frontend/APK) or Vercel rewrites to your persistent fixed-IP backend when enabling `ALLOW_LIVE_TRADING=true`.
2. **Multi-User Broker Integration Matrix:**
   - **Angel One (SmartAPI):** Developer signup (`smartapi.angelone.in`) does not require an Angel One Demat account; supports Publisher OAuth redirect (`/publisher-login`) + Individual setup.
   - **Dhan (DhanHQ v2):** True multi-user Partner OAuth consent (`/partner/generate-consent` -> `/partner/consume-consent`) available once onboarded as a Dhan Partner (`api@dhan.co`, no personal Demat needed) + Individual token mode.
   - **Zerodha (Kite Connect v3):** Multi-user apps require formal commercial/compliance partnership approval (`kiteconnect@zerodha.com`); Individual traders can connect privately using their own Kite Personal (`₹0/mo`) or Connect (`₹500/mo`) app via OAuth.
   - **Fyers (API v3):** Requires Third-Party App classification (`api-support@fyers.in`) for multi-user OAuth; Individual traders can connect privately with their own App ID & Secret.
   - **Upstox (API v2):** Requires active Upstox account for app registration and formal Business/Partner approval for public multi-user onboarding; Individual traders can connect privately via OAuth2.
   - **Groww (Trade API):** Single-account API only (`groww.in/trade-api`); Individual Groww traders connect their own personal bearer token strictly isolated to their account.
3. **Authorize Live Trading Only After Verification:**
   - Confirm **Risk Management** limits (`Confirm Risk Limits Reviewed for Live Mode`), verify broker session & Static IPv4 compliance, and set `ALLOW_LIVE_TRADING=true` on the persistent fixed-IP backend only when all Pre-Live Activation Checklist checks pass.
