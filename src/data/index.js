// Every data function the agents use, behind one object so a test can hand the
// graph its own. Each takes the run (symbol, base, name, cacheDir, nse) first.

import { fundamentals, insider, statement } from "./fundamentals.js";
import { macro } from "./macro.js";
import { indicatorWindow, snapshot, stockData } from "./market.js";
import { companyNews, globalNews, shortName } from "./news.js";
import { reddit, stocktwits } from "./social.js";
import { barsAsOf, closes, listing, profile, quoted, quotes, search } from "./yahoo.js";

export const liveData = {
  stockData, indicatorWindow, snapshot,
  bars: (run, asOfDate) => barsAsOf(run.symbol, asOfDate, run.cacheDir),
  companyNews, globalNews,
  macro: (run, indicator, asOfDate, lookBack) => macro(run.cacheDir, indicator, asOfDate, lookBack),
  fundamentals, statement, insider,
  stocktwits: (run, start, end) => stocktwits(run.base, start, end),
  reddit: (run, start, end) => reddit(run.base, shortName(run.name), start, end),
  closes, quoted, listing, profile, quotes, search,
};
