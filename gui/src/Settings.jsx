import { useState } from "react";
import { rupees } from "./format.js";
import { refreshQuotes, useQuotes } from "./quotes.js";
import { StockSearch } from "./StockSearch.jsx";
import { edits, updateWatchlist, useWatchlist } from "./watchlist.js";

// The current Claude models a section can name; any other ID can be typed.
const CLAUDE_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

// The models a section's runs use instead of .env's; empty fields keep .env's.
function SectionModels({ section, config, onSave }) {
  const [quick, setQuick] = useState(section.models?.quick ?? "");
  const [deep, setDeep] = useState(section.models?.deep ?? "");
  const ids = [...new Set([...CLAUDE_MODELS, ...Object.values(config.defaultModels ?? {}).flat()])];
  function submit(e) {
    e.preventDefault();
    const chosen = { ...(quick.trim() && { quick: quick.trim() }), ...(deep.trim() && { deep: deep.trim() }) };
    onSave(Object.keys(chosen).length ? chosen : null);
  }
  return (
    <form className="org-models" onSubmit={submit}>
      <label htmlFor="org-quick">Quick model<input id="org-quick" list="org-model-ids" spellCheck="false" placeholder={config.quickModel ?? ""} value={quick} onChange={(e) => setQuick(e.target.value)} /></label>
      <label htmlFor="org-deep">Deep model<input id="org-deep" list="org-model-ids" spellCheck="false" placeholder={config.deepModel ?? ""} value={deep} onChange={(e) => setDeep(e.target.value)} /></label>
      <datalist id="org-model-ids">{ids.map((id) => <option key={id} value={id} />)}</datalist>
      <button type="submit">Save models</button>
      <p className="hint">
        {section.models ? `${section.name} runs on its own models, through ${config.provider}.` : `${section.name} runs on .env's models, shown greyed.`}{" "}
        The quick model gathers data, scores headlines and runs the risk team; the deep model writes the reports and decides. Empty fields keep .env's.
      </p>
    </form>
  );
}

const exchange = (symbol) => (symbol.endsWith(".BO") ? "BSE" : "NSE");
const base = (symbol) => symbol.replace(/\.(NS|BO)$/, "");

// Sections on the left, the open section's stocks on the right. Every change
// is saved as it is made and the line beside the title says so.
function Organizer({ config }) {
  const { list, error: loadError } = useWatchlist();
  const quotes = useQuotes();
  const [open, setOpen] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [made, setMade] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState(null);
  if (loadError) return <p className="problem">Could not read the watchlist: {loadError}</p>;
  if (!list) return <p className="empty">Reading the watchlist…</p>;
  const sections = list.sections;
  const selected = sections.find((s) => s.name === open) ?? sections[0] ?? null;
  const named = (symbol) => quotes?.quotes?.find((q) => q.symbol === symbol);

  async function change(edit, done) {
    setError(null);
    try {
      await updateWatchlist(edit);
      refreshQuotes();
      setStatus(done);
      return true;
    } catch (e) {
      setError(e.message);
      setStatus("");
      return false;
    }
  }
  async function addSection(e) {
    e.preventDefault();
    if (await change((l) => edits.addSection(l, made), `Made ${made.trim()}.`)) {
      setOpen(made.trim());
      setMade("");
    }
  }
  async function rename(e, from) {
    e.preventDefault();
    const to = new FormData(e.currentTarget).get("name");
    if (await change((l) => edits.renameSection(l, from, to), `Renamed ${from} to ${to.trim()}.`)) {
      setRenaming(null);
      if (selected?.name === from) setOpen(to.trim());
    }
  }

  return (
    <>
      <div className="org">
        <div className="org-sections">
          <h3>Sections</h3>
          {sections.length ? (
            <ol>
              {sections.map((s, i) => (
                <li key={s.name} className={s === selected ? "is-selected" : undefined}>
                  {renaming === s.name ? (
                    <form className="org-rename" onSubmit={(e) => rename(e, s.name)}>
                      <label htmlFor="org-rename" className="sr-only">New name for {s.name}</label>
                      <input id="org-rename" name="name" defaultValue={s.name} maxLength={40} required autoFocus />
                      <button type="submit">Save</button>
                      <button type="button" className="link" onClick={() => setRenaming(null)}>Cancel</button>
                    </form>
                  ) : (
                    <button type="button" className="org-name" aria-pressed={s === selected} onClick={() => setOpen(s.name)}>{s.name} <span>{s.symbols.length}</span></button>
                  )}
                  {deleting === s.name ? (
                    <span className="org-tools org-confirm" role="group" aria-label={`Delete ${s.name}?`}>
                      Delete {s.name}{s.symbols.length ? ` and its ${s.symbols.length} stock${s.symbols.length === 1 ? "" : "s"}` : ""}?
                      <button type="button" onClick={async () => (await change((l) => edits.dropSection(l, s.name), `Deleted ${s.name}.`)) && setDeleting(null)}>Delete</button>
                      <button type="button" className="link" onClick={() => setDeleting(null)}>Keep</button>
                    </span>
                  ) : renaming !== s.name && (
                    <span className="org-tools">
                      <button type="button" className="icon" disabled={i === 0} aria-label={`Move ${s.name} up`} title="Move up" onClick={() => change((l) => edits.moveSection(l, s.name, -1), `Moved ${s.name} up.`)}>↑</button>
                      <button type="button" className="icon" disabled={i === sections.length - 1} aria-label={`Move ${s.name} down`} title="Move down" onClick={() => change((l) => edits.moveSection(l, s.name, 1), `Moved ${s.name} down.`)}>↓</button>
                      <button type="button" className="link" onClick={() => setRenaming(s.name)}>Rename</button>
                      <button type="button" className="link" onClick={() => setDeleting(s.name)}>Delete</button>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          ) : <p className="empty">No sections yet. Name your first one below, such as Banks or Small caps.</p>}
          <form className="org-new" onSubmit={addSection}>
            <label htmlFor="org-new">New section<input id="org-new" maxLength={40} required placeholder="Banks" value={made} onChange={(e) => setMade(e.target.value)} /></label>
            <button type="submit">Add section</button>
          </form>
        </div>

        <div className="org-stocks">
          {selected ? (
            <>
              <h3>{selected.name} <span>{selected.symbols.length} stock{selected.symbols.length === 1 ? "" : "s"}</span></h3>
              <SectionModels key={`${selected.name}|${JSON.stringify(selected.models ?? {})}`} section={selected} config={config}
                onSave={(models) => change((l) => edits.setModels(l, selected.name, models), models ? `${selected.name} now runs on quick ${models.quick ?? config.quickModel}, deep ${models.deep ?? config.deepModel}.` : `${selected.name} now runs on .env's models.`)} />
              <StockSearch id="org-search" label={`Add a stock to ${selected.name}`} placeholder={`Add to ${selected.name}: symbol or company`}
                onPick={(symbol) => change((l) => edits.addStocks(l, selected.name, [symbol]), `Added ${symbol} to ${selected.name}.`)} />
              {selected.symbols.length ? (
                <div className="scroll">
                  <table className="listing org-table">
                    <thead><tr><th>Stock</th><th className="n">Last price</th><th>Order</th><th>Move to</th><th><span className="sr-only">Remove</span></th></tr></thead>
                    <tbody>{selected.symbols.map((symbol, i) => {
                      const q = named(symbol);
                      const others = sections.filter((s) => s !== selected);
                      return (
                        <tr key={symbol}>
                          <td><b>{base(symbol)}</b> <small>{exchange(symbol)}</small><span className="org-co">{q?.name ?? ""}</span></td>
                          <td className="n">{q ? rupees(q.price) : "–"}</td>
                          <td className="org-order">
                            <button type="button" className="icon" disabled={i === 0} aria-label={`Move ${symbol} up`} title="Move up" onClick={() => change((l) => edits.moveStock(l, selected.name, symbol, -1), `Moved ${symbol} up.`)}>↑</button>
                            <button type="button" className="icon" disabled={i === selected.symbols.length - 1} aria-label={`Move ${symbol} down`} title="Move down" onClick={() => change((l) => edits.moveStock(l, selected.name, symbol, 1), `Moved ${symbol} down.`)}>↓</button>
                          </td>
                          <td>
                            {others.length ? (
                              <select aria-label={`Move ${symbol} to another section`} value="" onChange={(e) => e.target.value && change((l) => edits.moveStockTo(l, selected.name, symbol, e.target.value), `Moved ${symbol} to ${e.target.value}.`)}>
                                <option value="">Move to…</option>
                                {others.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
                              </select>
                            ) : <span className="hint">No other section</span>}
                          </td>
                          <td className="n"><button type="button" className="link" onClick={() => change((l) => edits.removeStock(l, selected.name, symbol), `Removed ${symbol} from ${selected.name}.`)}>Remove</button></td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              ) : <p className="empty">{selected.name} has no stocks yet. Search for one above.</p>}
            </>
          ) : <p className="empty">Make a section on the left, then add stocks to it here.</p>}
        </div>
      </div>
      <p className="org-status" role="status" aria-live="polite">{error ? "" : status}</p>
      {error && <p className="problem" role="alert">{error}</p>}
    </>
  );
}

// What the next run will use. It lives in .env, so this is read-only.
function Setup({ config }) {
  const rows = [
    ["Provider", config.provider],
    ["Quick model", config.quickModel ?? "none set"],
    ["Deep model", config.deepModel ?? "none set"],
    ["Model split", config.tiers === "paper" ? "Paper: the deep model writes and decides" : "Original: the deep model for the managers only"],
    ["Debate rounds", config.depth],
    ["Kronos", config.kronos ? `${config.kronos.model.split(",").join(" and ")}, ${config.kronos.horizon} sessions, ${config.kronos.samples} paths` : "off"],
    ["NSE filings", config.nse ? "on" : "off"],
    ["Scored over", `${config.holdingDays} sessions, then a month and a quarter`],
    ["Paper capital", rupees(config.capital, true)],
  ];
  return (
    <dl className="setup">
      {rows.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

export function Settings({ config }) {
  return (
    <div className="settings">
      <section className="panel" aria-labelledby="org-h">
        <header className="panel-head"><h2 id="org-h">Watchlist</h2><span>Each section is a tab in the sidebar</span></header>
        <Organizer config={config} />
        <p className="fineprint">
          A stock can sit in more than one section. To run a whole section, use <code>node src/cli.js daily --section "Name" --paper</code>;
          a plain <code>daily</code> runs every section and each stock the paper book holds.
        </p>
      </section>
      <section className="panel" aria-labelledby="setup-h">
        <header className="panel-head"><h2 id="setup-h">Run setup</h2><span>Set in .env; edit it there and restart the desk</span></header>
        <Setup config={config} />
      </section>
    </div>
  );
}
