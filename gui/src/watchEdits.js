// The watchlist edits the GUI makes, as pure functions: each returns a new
// list and leaves checking to the desk. Kept apart from the store so the
// tests can import them without a browser.

const same = (a, b) => a.toLowerCase() === b.trim().toLowerCase();
const map = (list, name, edit) => ({ sections: list.sections.map((s) => (same(s.name, name) ? edit(s) : s)) });
const shift = (items, i, by) => {
  const j = i + by;
  if (i < 0 || j < 0 || j >= items.length) return items;
  const out = [...items];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};

export const edits = {
  addSection: (list, name) => ({ sections: [...list.sections, { name: name.trim(), symbols: [] }] }),
  renameSection: (list, name, to) => map(list, name, (s) => ({ ...s, name: to.trim() })),
  dropSection: (list, name) => ({ sections: list.sections.filter((s) => !same(s.name, name)) }),
  moveSection: (list, name, by) => ({ sections: shift(list.sections, list.sections.findIndex((s) => same(s.name, name)), by) }),
  // A section's own models, or none to leave it to .env's.
  setModels: (list, name, models) => map(list, name, ({ models: _, ...rest }) => (models ? { ...rest, models } : rest)),
  addStocks: (list, name, symbols) => map(list, name, (s) => ({ ...s, symbols: [...s.symbols, ...symbols] })),
  removeStock: (list, name, symbol) => map(list, name, (s) => ({ ...s, symbols: s.symbols.filter((x) => x !== symbol) })),
  moveStock: (list, name, symbol, by) => map(list, name, (s) => ({ ...s, symbols: shift(s.symbols, s.symbols.indexOf(symbol), by) })),
  // Out of one section and into the end of another, unless it is there already.
  moveStockTo: (list, from, symbol, to) => {
    const out = map(list, from, (s) => ({ ...s, symbols: s.symbols.filter((x) => x !== symbol) }));
    return map(out, to, (s) => ({ ...s, symbols: s.symbols.includes(symbol) ? s.symbols : [...s.symbols, symbol] }));
  },
};
