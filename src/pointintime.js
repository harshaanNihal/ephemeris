// Point-in-time rules shared by every dated path (spec 05): a run dated in the
// past only sees what was public by that date.

import { addDays, istDate, todayIST } from "./india.js";

export function canonicalDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null;
}

export const isHistorical = (date) => Boolean(date) && date < todayIST();

// The date a tool serves: the model's date, never later than the run's. A model
// that omits the date or passes today's cannot walk past the run date.
export function asOf(requested, tradeDate) {
  if (!tradeDate) return requested;
  const parsed = canonicalDate(requested);
  return parsed && parsed <= tradeDate ? parsed : tradeDate;
}

const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

// [start, end] with the end clamped to the run date. A window wholly after the
// run date keeps its length and moves back to end there. No window can be
// guessed from an unreadable start or one after the end, so those are errors
// for the model.
export function asOfWindow(start, end, tradeDate) {
  const s = canonicalDate(start);
  if (!s) throw new Error(`start_date ${JSON.stringify(start)} is not a date; give it as YYYY-MM-DD`);
  const oldEnd = canonicalDate(end);
  if (oldEnd && s > oldEnd) throw new Error(`start_date ${s} is after end_date ${oldEnd}; give the earlier date first`);
  const e = asOf(end, tradeDate);
  if (e === end || s <= e) return [s, e];
  const span = oldEnd && oldEnd >= s ? daysBetween(s, oldEnd) : 0;
  return [addDays(e, -span), e];
}

// Midnight IST at the start of `date`, as epoch milliseconds.
export const istMidnight = (date) => Date.parse(`${date}T00:00:00+05:30`);

// Whether an item published at `publishedMs` belongs in [start, end], read in
// IST so news from the early hours after the run date does not leak in. An
// undated item is kept only when the window reaches the present.
export function inWindow(publishedMs, start, end, now = Date.now()) {
  if (publishedMs == null || Number.isNaN(publishedMs)) return end >= istDate(new Date(now - 864e5));
  return istMidnight(start) <= publishedMs && publishedMs < istMidnight(addDays(end, 1));
}

// A placeholder for a window a feed could not observe, else null. Feeds that only
// serve recent items say nothing about an older window, so an empty result there
// is not an absence.
export function coverageGap(publishedMs, start, end, source, subject, now = Date.now()) {
  const oldest = Math.min(now, ...publishedMs.filter((t) => t != null));
  let reason = null;
  if (end > istDate(new Date(now))) reason = "the window extends past today";
  else if (istDate(new Date(oldest)) > start) reason = "it only serves recent items";
  return reason && `<${source} unavailable for ${start}..${end}: ${reason}, so this is not an absence of ${subject}>`;
}

export function withheld(title, label, date, why) {
  return `# ${title} for ${label}\n# Point-in-time as of: ${date}\n\n${title} withheld for this date. ${why}`;
}

export const PROFILE_WITHHELD =
  "Yahoo serves only present-day profile values with no historical vintage: market cap, valuation " +
  "multiples, the 52-week range and TTM figures move with today's quote, and even the name, sector " +
  "and industry are today's. Serving them would put post-decision information into this analysis.";
