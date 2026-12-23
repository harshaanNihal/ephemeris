// The watchlist's sections, shared by the sidebar and the Settings view: one
// copy, loaded once, replaced by whatever the desk saves, so a change in one
// place shows in the other at once. Every change is a whole new list sent to
// the desk, which checks new symbols and answers with the list it kept.

import { useSyncExternalStore } from "react";
import { api } from "./api.js";

let current = null;
let failure = null;
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());

function subscribe(listener) {
  listeners.add(listener);
  if (!current && !failure && listeners.size === 1) api.watchlist().then((l) => { current = l; notify(); }, (e) => { failure = e.message; notify(); });
  return () => listeners.delete(listener);
}

const snapshot = () => ({ list: current, error: failure });
let last = snapshot();
const read = () => (last.list === current && last.error === failure ? last : (last = snapshot()));

export const useWatchlist = () => useSyncExternalStore(subscribe, read);

// Applies `edit` to the list the desk holds now, read again because the
// terminal or another tab may have saved since, and saves the result. Edits
// made in quick succession wait their turn, so each builds on the one before
// instead of on the list as it was when its button was drawn. Resolves to the
// list the desk kept, or rejects with its reason; a refused edit leaves the
// list as it was for the next.
let queue = Promise.resolve();
export function updateWatchlist(edit) {
  const saved = queue.then(async () => {
    current = await api.watchlist();
    failure = null;
    notify();
    current = await api.saveWatchlist(edit(current));
    notify();
    return current;
  });
  queue = saved.catch(() => {});
  return saved;
}

export { edits } from "./watchEdits.js";
