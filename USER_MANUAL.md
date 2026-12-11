# TradePulse Pro — Simple Trader User Manual

Welcome to **TradePulse Pro**! This guide is written for stock and options traders—no programming knowledge is needed.

---

## 1. Understanding the Top Bar & Safety Badges
- **Mode Badge (Top Strip):** Always check the banner at the very top:
  - **PAPER MODE (Amber):** You are practicing with **₹10,00,000 virtual money**. No real money is at risk.
  - **OBSERVATION / SIGNAL MODE (Blue):** Charts and alerts work, but no orders are placed.
  - **LIVE MODE (Red):** Only available after connecting a verified broker and confirming risk rules.
- **IST Clock & Market Status:** Shows Indian Standard Time (`Asia/Kolkata`) and whether NSE/BSE is Open, Pre-Open, Closed, or on an Exchange Holiday.
- **Emergency Controls Bar:** Always visible right below the top bar:
  - **Pause Auto:** Stops automated entries immediately while keeping Stop-Loss protection active on open trades.
  - **Disable Entries:** Blocks any new buy/sell entries.
  - **Cancel Pending:** Cancels unfilled limit orders.
  - **Exit All:** Closes all open positions (asks for confirmation first).

---

## 2. How to Read the 5-Minute Candlestick Chart
- Open **Live Charts (5m)** or **Overview Dashboard**.
- Each green candle means the price closed higher than it opened during that 5-minute IST window (starting `09:15`, `09:20`, `09:25`, ...).
- Each red candle means the price closed lower than it opened.
- The **wicks (thin lines)** show the highest and lowest price traded during those 5 minutes.
- Use the toolbar to toggle **EMA 9, EMA 21, SMA 50, VWAP, Bollinger Bands, Supertrend**, draw Support/Resistance price lines, or export a chart screenshot.

---

## 3. Paper Trading & Options Chain
1. Go to **Options Chain** to inspect Call (`CE`) and Put (`PE`) premiums, Open Interest, PCR, and theoretical Greeks around the highlighted **ATM Strike**.
2. Click **Buy CE** or **Buy PE** to practice a simulated order, or visit **Paper Trading** to choose between **Buy Call, Buy Put, Sell Call, Sell Put**, adjust virtual capital, or reset your virtual account.
3. Track live profit/loss, edit Stop-Loss or Target levels, and exit trades from **Open Positions**.

---

## 4. Creating & Testing Strategies (No Coding Required)
1. Go to **Strategy Builder**.
2. Pick one of the **15 built-in educational templates** (all disabled by default) or click **New Strategy**.
3. Choose your instrument (e.g., `NIFTY 50`), timeframe (`5m`), direction (`Buy Call` / `Buy Put`), and add Entry/Exit rules (e.g., `EMA(9) crosses_above EMA(21)`).
4. Click **Save Strategy Version**.
5. Test it safely in **Backtesting** to inspect equity curves, win rate, drawdown, and CSV/PDF reports—remembering that past simulation does not guarantee future results.
6. Enable the strategy on the **Algo Trading** page to run automatically in Paper mode!

---

## 5. Setting Risk Limits & Troubleshooting
- Visit **Risk Management** to set your Stop-Loss %, Target %, Trailing SL, Max Daily Loss, Max Capital Exposure, and Trading Hours (`09:20`–`15:15 IST`).
- Remember: Stop-loss orders may experience slippage during sudden market gaps or low liquidity.
- If the **Feed Interrupted** warning appears (you can test this in **Settings → Test Feed Interruption Safety**), TradePulse Pro automatically blocks new automated entries until healthy data resumes.
