# Before any real order

Phase 1 is analysis and paper trading. Nothing here places an order. These are
the rules that would apply before it could, as of November 2026. They are a
checklist for a conversation with a broker and, if needed, a lawyer; they are
not legal advice.

## SEBI

- **Retail algorithmic trading framework.** SEBI's February 2025 circular on
  safer retail participation in algo trading became fully mandatory on
  1 April 2026 after a phased rollout. Automated orders go only through a
  broker's API, carry an exchange-issued algo ID, and strategies above the
  exchanges' order-rate threshold must be registered through the broker. API
  access needs the broker's authentication and, at most brokers, a
  whitelisted static IP. An LLM-driven strategy would need to be registered
  through the broker before it sends orders.
- **Order-to-trade ratio.** A February 2026 circular on order-to-trade ratios
  took effect on 6 April 2026. A loop that places and cancels orders would
  need to stay inside it.
- **Research Analyst Regulations, 2014 (amended December 2024).** Sharing these
  reports or ratings with anyone else as buy/sell recommendations is research
  analyst activity and needs SEBI registration. The 2024 amendments also make a
  registered analyst disclose AI tool use to clients and stay responsible for
  the tool's output. Personal use needs none of this.
- **Investment Adviser Regulations, 2013.** Personalised advice for a fee is
  investment advice and needs IA registration.
- **Finfluencer restrictions (August 2024).** Regulated entities may not
  associate with unregistered people giving advice or performance claims.
  Publishing the bot's track record publicly falls near this line.
- **Insider trading (PIT Regulations, 2015).** Trading on unpublished
  price-sensitive information is prohibited whatever tool decides it.

## Exchange and broker mechanics

- **No overnight short in cash equities.** A retail account can short only
  intraday (squared off the same day) or through futures and options or SLB.
  The paper book already treats Sell and Underweight as exit or trim.
- **T+1 settlement.** Shares sold are not paid for until the next day; shares
  bought cannot be sold before delivery except intraday.
- **Price bands and circuit filters.** Stocks move within 2, 5, 10 or 20
  percent bands; an order outside the band is rejected. Some names sit in
  surveillance frameworks (ASM, GSM) with higher margins or trade-for-trade
  settlement.
- **Costs.** Securities Transaction Tax (0.1% each side on delivery), stamp
  duty on buys, exchange and SEBI charges, GST on charges, and brokerage.
  The paper book charges a flat 12 basis points per side (`EPHEMERIS_PAPER_COST_BPS`).
- **Market hours.** Pre-open 09:00 to 09:15 IST, continuous trading 09:15 to
  15:30 IST, on NSE trading days.

## Data

- **Licensing.** Yahoo Finance data is for personal use. NSE real-time and
  end-of-day data for redistribution or commercial use needs an NSE data
  licence or a vendor that holds one. NSE's website endpoints are not an API
  with a contract.
- **Point-in-time.** Live trading removes the look-ahead problem, but the
  backtest's limits in `docs/spec/07-us-only.md` mean its figures are
  indicative.

## Sources

- SEBI retail algo framework timeline: [Business Standard](https://www.business-standard.com/markets/news/sebi-extends-retail-algo-trading-framework-rollout-to-2026-125093000956_1.html),
  [Taxscan](https://www.taxscan.in/top-stories/sebi-extends-timeline-for-retail-algo-trading-framework-full-implementation-from-apr-1-2026-1433982),
  [FYERS notice](https://fyers.in/notice-board/new-sebi-framework-for-retail-algo-trading-from-april-01-2026/).
  These are secondary sources; check the circulars on sebi.gov.in before acting.
