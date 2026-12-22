import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

// Each evidence cell names files and the symbols in them: `src/a.js` `x`, `y`, `src/b.js`.
test("every code pointer in the paper doc names a symbol that exists", async () => {
  const doc = await readFile(new URL("docs/spec/10-paper.md", root), "utf8");
  const rows = doc.split("\n").filter((l) => /^\| .+ \| .+ \| .*`/.test(l) && !l.startsWith("|---"));
  assert.ok(rows.length > 15, "the Followed table was found");
  const missing = [];
  for (const row of rows) {
    let file = null;
    let text = "";
    for (const [, token] of row.split("|").at(-2).matchAll(/`([^`]+)`/g)) {
      if (/^[\w./-]+\.(js|jsx|md)$/.test(token)) {
        file = token;
        text = await readFile(new URL(file, root), "utf8").catch(() => (missing.push(file), ""));
      } else if (file && !new RegExp(`\\b${token}\\b`).test(text)) missing.push(`${file} ${token}`);
    }
  }
  assert.deepEqual(missing, []);
});
