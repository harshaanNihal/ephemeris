// Live prices from the desk's /api/quotes. One poller serves the whole page and
// only the components that show a price subscribe, so a tick never re-renders
// a chart. The server says whether NSE is open: the poller refreshes every 30
// seconds while it is and the tab is showing, and checks every 5 minutes
// otherwise so it sees the open. On an exported page the prices are the ones
// at export.

import { useSyncExternalStore } from "react";
import { api, readOnly } from "./api.js";

let current = null;
let timer = null;
let ticks = 0;
const listeners = new Set();

const load = () => api.quotes().then((q) => {
  current = q;
  for (const listener of listeners) listener();
}, () => {});

function subscribe(listener) {
  listeners.add(listener);
  if (listeners.size === 1) {
    load();
    if (!readOnly) timer = setInterval(() => document.visibilityState === "visible" && (current?.open || ++ticks % 10 === 0) && load(), 30_000);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) clearInterval(timer);
  };
}

export const useQuotes = () => useSyncExternalStore(subscribe, () => current);

// Fetch now, as after a stock joins the watchlist, instead of at the next tick.
export const refreshQuotes = () => load();

export const quoteFor = (quotes, symbol) => quotes?.quotes?.find((q) => q.symbol === symbol) ?? null;
