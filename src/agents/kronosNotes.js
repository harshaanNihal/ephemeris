// The cautions a Kronos forecast can carry, worded once for the report and
// the GUI. The GUI imports this file, so it stays free of Node modules.

// Below this many candles a forecast is flagged: Kronos's own daily tests
// read 40 (arXiv:2508.02739, Table 8).
export const SHORT_HISTORY = 60;

// day formats a YYYY-MM-DD date for the reader.
export function kronosNotes(f, day = (d) => d) {
  return [
    ...(f.shortHistory ? [{ kind: "short-history", title: "Short history", text: `only ${f.lookback} daily candles, from ${day(f.history[0].date)}. Kronos's own daily tests read 40 or more, so treat this forecast with extra caution.` }] : []),
    ...(f.pointInTime ? [] : [{ kind: "not-point-in-time", title: "Not point-in-time", text: `Kronos was trained on market data up to June 2024, which covers ${day(f.asOf)} and what came after, so this forecast may have seen the outcome.` }]),
    ...(f.calendarKnown === false ? [{ kind: "calendar-unknown", title: "Calendar unknown", text: `NSE's trading holidays for ${f.steps.at(-1).date.slice(0, 4)} are not in Ephemeris yet, so a forecast day may fall on a holiday.` }] : []),
  ];
}
