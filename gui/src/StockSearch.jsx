import { useEffect, useState } from "react";
import { api } from "./api.js";

// A box that finds NSE and BSE stocks by symbol or company name as you type
// and hands the one picked to `onPick`. Enter on typed text sends the text
// itself, which the desk looks up. `onPick` resolves true once the stock is in.
export function StockSearch({ id, label, placeholder = "Add a stock: symbol or company", onPick, disabled = false }) {
  const [text, setText] = useState("");
  const [hits, setHits] = useState([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) {
      setHits([]);
      return undefined;
    }
    let stale = false;
    const wait = setTimeout(() => api.search(q).then((found) => {
      if (stale) return;
      setHits(found);
      setActive(-1);
      setOpen(true);
    }, () => !stale && setHits([])), 250);
    return () => {
      stale = true;
      clearTimeout(wait);
    };
  }, [text]);

  async function pick(symbol) {
    setBusy(true);
    const added = await onPick(symbol);
    setBusy(false);
    if (added) {
      setText("");
      setHits([]);
      setOpen(false);
    }
  }

  function onKey(e) {
    if (e.key === "ArrowDown" && hits.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % hits.length);
    } else if (e.key === "ArrowUp" && hits.length) {
      e.preventDefault();
      setActive((a) => (a <= 0 ? hits.length - 1 : a - 1));
    } else if (e.key === "Escape") {
      setOpen(false);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && active >= 0) pick(hits[active].symbol);
      else if (text.trim()) pick(text.trim());
    }
  }

  const list = `${id}-hits`;
  const shown = open && hits.length > 0;
  return (
    <div className="search">
      <label htmlFor={id} className="sr-only">{label}</label>
      <input id={id} type="search" role="combobox" autoComplete="off" spellCheck="false" placeholder={placeholder} disabled={disabled || busy}
        aria-expanded={shown} aria-controls={list} aria-autocomplete="list" aria-activedescendant={shown && active >= 0 ? `${list}-${active}` : undefined}
        value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={() => setOpen(false)} onFocus={() => hits.length && setOpen(true)} />
      {shown && (
        <ul id={list} role="listbox" className="search-hits" aria-label={`Stocks matching ${text.trim()}`}>
          {hits.map((h, i) => (
            <li key={h.symbol} id={`${list}-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); pick(h.symbol); }}>
              <span><b>{h.symbol.replace(/\.(NS|BO)$/, "")}</b> <small>{h.exchange}</small></span>
              <span className="hit-name">{h.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
