// Files of one JSON value per line, added to as each value is made: the
// journal, the outcomes, the levels and the Kronos record. A line cut short
// by a crash or a full disk is skipped when read, so what it held is made
// again, and the next line starts on a line of its own instead of joining it.

import { mkdir, open, readFile } from "node:fs/promises";
import { dirname } from "node:path";

export async function readLines(path) {
  const text = await readFile(path, "utf8").catch(() => "");
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // a torn line
    }
  }
  return rows;
}

export async function appendLine(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const file = await open(path, "a+");
  try {
    const { size } = await file.stat();
    const last = Buffer.alloc(1);
    if (size) await file.read(last, 0, 1, size - 1);
    await file.write(`${size && last[0] !== 0x0a ? "\n" : ""}${JSON.stringify(value)}\n`);
  } finally {
    await file.close();
  }
}
