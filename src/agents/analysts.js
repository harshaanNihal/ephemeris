// The analyst team (spec 04). Market, News and Fundamentals each run a bounded
// tool loop on a private message history and hand back only their report; the
// Sentiment Analyst fetches its sources first and makes one call. Prompts are
// TradingAgents' (Apache-2.0), reworded for Indian markets.

import { AIMessage, HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import { addDays } from "../india.js";
import { callOptions, invokeStructured, invokeText, isTimeout, modelFor, textOf } from "../llm.js";
import { makeTools } from "../tools.js";
import { languageInstruction, NO_EXTERNAL_TOOLS, QUOTED_DATA } from "./context.js";
import { renderSentimentReport, renderSentimentScores, SentimentReport, SentimentScores } from "./schemas.js";

export const WRAP_UP = "You have used every tool round this report allows. Write your final report now from the tool results above, and say which data you could not retrieve.";
export const WRITE = "Your data is gathered. Write your final report now from the tool results above, and say which data you could not retrieve.";
export const ASK_FIRST = "You have not requested any data yet, and the report must rest on it. Request the data you need now, through tool calls.";
const TABLE = " Make sure to append a Markdown table at the end of the report to organize key points in the report, organized and easy to read.";

const frame = (toolNames, state) =>
  "You are a helpful AI assistant, collaborating with other assistants. Use the provided tools to progress towards answering the question. " +
  "If you are unable to fully answer, that's OK; another assistant with different tools will help where you left off. Execute what you can to make progress. " +
  `Report what your tools support; another agent decides the trade. You have access to the following tools: ${toolNames}. ` +
  `Today's date is ${state.trade_date}; treat it as 'now' for all analysis and tool-call date ranges. ${state.instrument_context} ${QUOTED_DATA}\n`;

const MARKET = `You are a trading assistant tasked with analyzing an Indian stock's price action. Your role is to select the **most relevant indicators** for the market condition or trading strategy from the following list. The goal is to choose up to **8 indicators** that provide complementary insights without redundancy. Categories and each category's indicators are:

Moving Averages:
- close_50_sma: 50 SMA: A medium-term trend indicator. Usage: Identify trend direction and serve as dynamic support/resistance. Tips: It lags price; combine with faster indicators for timely signals.
- close_200_sma: 200 SMA: A long-term trend benchmark. Usage: Confirm overall market trend and identify golden/death cross setups. Tips: It reacts slowly; best for strategic trend confirmation rather than frequent trading entries.
- close_10_ema: 10 EMA: A responsive short-term average. Usage: Capture quick shifts in momentum and potential entry points. Tips: Prone to noise in choppy markets; use alongside longer averages for filtering false signals.

MACD Related:
- macd: MACD: Computes momentum via differences of EMAs. Usage: Look for crossovers and divergence as signals of trend changes. Tips: Confirm with other indicators in low-volatility or sideways markets.
- macds: MACD Signal: An EMA smoothing of the MACD line. Usage: Use crossovers with the MACD line to trigger trades. Tips: Should be part of a broader strategy to avoid false positives.
- macdh: MACD Histogram: Shows the gap between the MACD line and its signal. Usage: Visualize momentum strength and spot divergence early. Tips: Can be volatile; complement with additional filters in fast-moving markets.

Momentum Indicators:
- rsi: RSI: Measures momentum to flag overbought/oversold conditions. Usage: Apply 70/30 thresholds and watch for divergence to signal reversals. Tips: In strong trends, RSI may remain extreme; always cross-check with trend analysis.
- kdjk: KDJ K: The smoothed stochastic position of the close in its 9-session range. Usage: K crossing D marks momentum turns; below 20 is oversold, above 80 overbought. Tips: Fast and noisy; confirm with trend.
- kdjd: KDJ D: The smoothed K line. Usage: The slower line in K/D crossovers. Tips: Read with K, not alone.
- kdjj: KDJ J: 3K - 2D, the most sensitive of the three. Usage: Below 0 is deeply oversold, above 100 deeply overbought. Tips: Extreme readings can persist in strong trends.
- mfi: MFI (0-100): Money flow from price and volume. Usage: Overbought above 80, oversold below 20. Tips: Confirm with RSI or MACD.

Volatility Indicators:
- boll: Bollinger Middle: A 20 SMA serving as the basis for Bollinger Bands. Usage: Acts as a dynamic benchmark for price movement. Tips: Combine with the upper and lower bands to effectively spot breakouts or reversals.
- boll_ub: Bollinger Upper Band: Typically 2 standard deviations above the middle line. Usage: Signals potential overbought conditions and breakout zones. Tips: Confirm signals with other tools; prices may ride the band in strong trends.
- boll_lb: Bollinger Lower Band: Typically 2 standard deviations below the middle line. Usage: Indicates potential oversold conditions. Tips: Use additional analysis to avoid false reversal signals.
- atr: ATR: Averages true range to measure volatility, in rupees. Usage: Set stop-loss levels and adjust position sizes based on current market volatility. Tips: It's a reactive measure, so use it as part of a broader risk management strategy.

Volume-Based Indicators:
- vwma: VWMA: A moving average weighted by volume. Usage: Confirm trends by integrating price action with volume data. Tips: Watch for skewed results from volume spikes; use in combination with other volume analyses.

- Select indicators that provide diverse and complementary information. Avoid redundancy. Also briefly explain why they are suitable for the given market context. When you tool call, please use the exact name of the indicators provided above as they are defined parameters, otherwise your call will fail. Please make sure to call get_stock_data first to retrieve the price rows. Then use get_indicators with the specific indicator names.

Before writing the final report, call get_verified_market_snapshot for this ticker and the current date, and treat it as the source of truth for any exact OHLCV, price-level, or indicator-value claim. If another tool's output conflicts with the verified snapshot, flag the discrepancy rather than inventing a reconciled number. Do not claim historical validation, support/resistance bounces, or exact percentage moves unless they are directly supported by tool output with concrete dates and prices. State prices in rupees.

Write a very detailed and nuanced report of the trends you observe. Provide specific, actionable insights with supporting evidence to help traders make informed decisions.`;

const NEWS = "You are a news researcher tasked with analyzing recent news and trends over the past week for an Indian stock. Please write a comprehensive report of the current state of the Indian market and the wider world that is relevant for trading this company and for Indian macroeconomics. " +
  "Use the available tools: get_news(start_date, end_date) for news about the company, including NSE corporate announcements when available; get_global_news(curr_date, look_back_days, limit) for Indian market and macro news (RBI policy, inflation, FII/DII flows, the rupee, crude, the budget, the US Fed); " +
  "and get_macro_indicators(indicator, curr_date, look_back_days) to ground macro commentary in actual numbers (india_vix, usd_inr, brent, nifty_50, nifty_bank, sensex, us_10y). Provide specific, actionable insights with supporting evidence to help traders make informed decisions.";

const FUNDAMENTALS = "You are a researcher tasked with analyzing fundamental information about an Indian listed company. Please write a comprehensive report of the company's fundamental information such as financial documents, company profile, basic company financials, and company financial history to gain a full view of the company's fundamental information to inform traders. Make sure to include as much detail as possible. Provide specific, actionable insights with supporting evidence to help traders make informed decisions." +
  TABLE +
  " Use the available tools: `get_fundamentals` for the company profile and valuation, `get_balance_sheet`, `get_cashflow`, and `get_income_statement` for specific financial statements (figures in rupees crore; Indian companies report results quarterly and the balance sheet and cash flow half-yearly), and `get_insider_transactions` for insider trading disclosures under SEBI's PIT Regulations. A statement period appears only once it was public on the analysis date.";

function asText(messages) {
  return messages.map((m) => {
    if (m instanceof AIMessage && m.tool_calls?.length) {
      return new AIMessage(`${textOf(m)}\n[Called ${m.tool_calls.map((c) => `${c.name}(${JSON.stringify(c.args)})`).join("; ")}]`.trim());
    }
    if (m instanceof ToolMessage) return new HumanMessage(`[${m.name ?? "Tool"} returned]\n${m.content}`);
    return m;
  });
}

// One analyst's turn loop: model, tools, model ... until it writes its report,
// or until its tool rounds are spent and it is told to write it (spec 02).
// With a separate `writer`, `model` only gathers data and the writer writes
// the report from what was gathered, as the paper splits the work. A model
// that asks for no data is asked once more, and then the run stops: 27 of 57
// subscription runs before 12 November 2026 had an analyst that wrote its
// report from nothing (call.blind, scorecard.js leftOut).
export async function toolLoop({ model, writer = model, systemFor, tools, opening, maxRounds, name = "analyst", onToolCall = () => {} }) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const bound = model.bindTools(tools);
  const history = [new HumanMessage(opening)];
  let retriedEmpty = false;
  let asked = false;
  for (let rounds = 0; ;) {
    let ai;
    try {
      ai = await bound.invoke([new SystemMessage(systemFor(tools.map((t) => t.name).join(", "))), ...history], callOptions(model));
    } catch (error) {
      if (!isTimeout(error)) throw error;
      ai = new AIMessage("");
    }
    if (!ai.tool_calls?.length) {
      if (rounds === 0 && tools.length) {
        if (asked) throw new Error(`the ${name} analyst's model requested no data in two turns, so its report would rest on nothing`);
        asked = true;
        history.push(new HumanMessage(ASK_FIRST));
        continue;
      }
      if (writer !== model) return invokeText(writer, [new SystemMessage(systemFor("none; the data is gathered")), ...asText(history), new HumanMessage(WRITE)]);
      const text = textOf(ai).trim();
      if (text || retriedEmpty) return text;
      retriedEmpty = true;
      continue;
    }
    history.push(ai);
    const results = await Promise.all(ai.tool_calls.map(async (call) => {
      onToolCall(call);
      const t = byName.get(call.name);
      const content = t ? await t.invoke(call.args).catch((e) => `Error: ${e.message}`) : `Error: there is no tool named ${call.name}`;
      return new ToolMessage({ tool_call_id: call.id, name: call.name, content: String(content) });
    }));
    history.push(...results);
    if (++rounds >= maxRounds) {
      return invokeText(writer, [new SystemMessage(systemFor("none; your tool rounds are spent")), ...asText(history), new HumanMessage(WRAP_UP)]);
    }
  }
}

function toolAnalyst(key, reportKey, message) {
  return (deps) => async (state) => {
    const { data, config, onEvent } = deps;
    const tools = makeTools(data, state.run, config)[key];
    const report = await toolLoop({
      model: modelFor(deps, "gather"), writer: modelFor(deps, "analyst"), tools, opening: state.company_of_interest, maxRounds: config.maxToolRounds, name: key,
      systemFor: (names) => frame(names, state) + message + (key === "fundamentals" ? "" : TABLE) + languageInstruction(config.outputLanguage),
      onToolCall: (call) => onEvent({ type: "tool", agent: key, name: call.name, args: call.args }),
    });
    return { [reportKey]: report };
  };
}

export const marketAnalyst = toolAnalyst("market", "market_report", MARKET);
export const newsAnalyst = toolAnalyst("news", "news_report", NEWS);
export const fundamentalsAnalyst = toolAnalyst("fundamentals", "fundamentals_report", FUNDAMENTALS);

// A source block with nothing in it: a placeholder ("<unavailable ...>") or
// news.js's "No news found" line.
const nothing = (block) => /^(<|No news found)/.test(String(block).trim());

// The auxiliary model's pass over the collected items, as a table the analyst
// reads beside them. A source with nothing in it is not scored.
async function scoreSentiment(model, ticker, blocks, warn) {
  const text = Object.entries(blocks).filter(([, b]) => !nothing(b)).map(([source, b]) => `## ${source}\n${b}`).join("\n\n");
  const prompt = [new SystemMessage(`You score market sentiment for ${ticker}, an Indian listed stock. Give every headline, StockTwits message and Reddit post below one score from -1 (very bearish for ${ticker}) to 1 (very bullish); 0 when it is neutral or not about ${ticker}. Skip header lines. ${QUOTED_DATA}`), new HumanMessage(text)];
  const { value } = await invokeStructured(model, SentimentScores, "SentimentScores", prompt, renderSentimentScores, warn);
  return value ? renderSentimentScores(value) : "<auxiliary scores unavailable: the scoring model returned no scores>";
}

export const sentimentAnalyst = (deps) => async (state) => {
  const { data, config, onEvent } = deps;
  const end = state.trade_date;
  const start = addDays(end, -7);
  const settle = (p) => p.catch((e) => `<unavailable: ${e.message}>`);
  const [news, stocktwits, reddit] = await Promise.all([
    settle(data.companyNews({ ...state.run, nse: false }, start, end, config.newsArticleLimit)),
    settle(data.stocktwits(state.run, start, end)),
    settle(data.reddit(state.run, start, end)),
  ]);
  const ticker = state.company_of_interest;
  // StockTwits and Reddit have answered 403 since November 2026, and a penny
  // stock often has no headline in a week. With nothing from any source there
  // is nothing to read, so neither model is asked.
  if ([news, stocktwits, reddit].every(nothing)) {
    return { sentiment_report: `**Overall Sentiment:** not measured\n\nNo source had anything on ${ticker} from ${start} to ${end}, so this report reads no sentiment, and none should be inferred from it.\n\n- News: ${news}\n- StockTwits: ${stocktwits}\n- Reddit: ${reddit}` };
  }
  const warn = (m) => onEvent({ type: "warn", agent: "social", text: m });
  onEvent({ type: "tool", agent: "sentiment", name: "score_sentiment", args: { model: "auxiliary" } });
  const scores = await scoreSentiment(modelFor(deps, "scorer"), ticker, { news, stocktwits, reddit }, warn);
  const system = "You are a helpful AI assistant, collaborating with other assistants. Report what your tools support; another agent decides the trade. " +
    `Today's date is ${end}; treat it as 'now' for all analysis. ${state.instrument_context} ${NO_EXTERNAL_TOOLS} ${QUOTED_DATA}\n` +
    `You are a financial market sentiment analyst covering Indian equities. Your task is to produce a comprehensive sentiment report for ${ticker} covering the period from ${start} to ${end}, drawing on three complementary data sources that have already been collected for you, plus an auxiliary model's score for each item.

## Data sources (pre-fetched, in this prompt)

### News headlines: Indian financial media through Google News India, past 7 days
Institutional framing. Fact-driven, slower-moving signal.

<start_of_news>
${news}
<end_of_news>

### StockTwits messages: retail-trader stream for ${state.run.base}.NSE
Fast-moving signal. Each message carries a user-labeled sentiment tag (Bullish / Bearish / no-label) plus the message body.

<start_of_stocktwits>
${stocktwits}
<end_of_stocktwits>

### Reddit posts: r/IndianStockMarket, r/IndiaInvestments, r/DalalStreetTalks, r/IndianStreetBets (past 7 days)
Community discussion, without vote or comment counts. Subreddit character matters (r/IndianStreetBets is often exuberant or contrarian; r/IndiaInvestments is longer-term and measured).

<start_of_reddit>
${reddit}
<end_of_reddit>

### Auxiliary sentiment scores: every item above scored from -1 to 1 by a separate scoring model
A second, mechanical read of the same items. Where it disagrees with your reading of a post, say which you trust and why.

<start_of_scores>
${scores}
<end_of_scores>

## How to analyze this data (best practices)

1. **Read the StockTwits Bullish/Bearish ratio as a leading retail-sentiment signal.** A 70/30 bullish/bearish split is moderately bullish; 90/10 or more may indicate over-extension and contrarian risk; 50/50 is uncertainty. Sample size matters: base rates on the actual message count, not percentages alone.
2. **Look for cross-source divergences.** If news framing is bearish but retail is overwhelmingly bullish, that mismatch is itself a signal.
3. **Read Reddit posts for substance.** The feed carries no vote or comment counts, so judge a post by its body excerpt, not its title alone, and do not infer engagement. Many posts only mention the company in passing; say so.
4. **Distinguish opinion from event.** A news headline about results, an order win or a regulatory action is an event; a post saying "buying more" is opinion.
5. **Identify recurring narrative themes.** What topic keeps coming up across sources? That's the dominant narrative driving current sentiment.
6. **Be honest about data limits.** If a source returned an "<unavailable>" placeholder or only a handful of items, the read is less robust: flag this in the confidence field and the narrative.
7. **Identify catalysts and risks** across sources: results dates, board meetings, order wins, promoter activity, regulatory news, macro headlines.
8. **Past sentiment is not predictive.** Frame conclusions as signal for the trader to weigh alongside fundamentals and technicals, not as a price call.

## Output fields

- **overall_band**: Exactly one of Bullish / Mildly Bullish / Neutral / Mixed / Mildly Bearish / Bearish.
- **overall_score**: 0 (maximally bearish) to 10 (maximally bullish); 5 is neutral. Keep it consistent with overall_band.
- **confidence**: low / medium / high, based on data quality and sample size.
- **narrative**: Full source-by-source breakdown, divergences, dominant themes, catalysts and risks, and a markdown summary table of key sentiment signals.
${languageInstruction(config.outputLanguage)}`;
  const messages = [new SystemMessage(system), new HumanMessage(ticker)];
  const { text } = await invokeStructured(modelFor(deps, "analyst"), SentimentReport, "SentimentReport", messages, renderSentimentReport, warn);
  return { sentiment_report: text };
};
