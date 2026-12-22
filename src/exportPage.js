// The read-only page: the built GUI beside a snapshot of the desk. `ephemeris
// export` writes it from the real data folder, and demo/build.js from an
// invented one.

import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Copies the built GUI in `gui` to `out`, writes the snapshot `take` resolves
// to beside it and marks index.html to read it. Returns that index.html.
export async function writePage(gui, out, take) {
  await cp(gui, out, { recursive: true });
  // The reports are nearly all of the snapshot, so each month's go in a file
  // of their own, read when a run is opened. The page opens on the small one,
  // no file nears a host's size limit, and a past month rarely changes.
  const { runDetails, ...rest } = await take();
  await writeFile(join(out, "snapshot.json"), JSON.stringify(rest));
  const months = Object.groupBy(Object.entries(runDetails), ([id]) => id.split("/")[1].slice(0, 7));
  for (const [month, runs] of Object.entries(months)) await writeFile(join(out, `runs-${month}.json`), JSON.stringify(Object.fromEntries(runs)));
  const index = join(out, "index.html");
  const html = (await readFile(index, "utf8")).replace("<head>", '<head>\n    <meta name="ephemeris-snapshot" content="snapshot.json">');
  await writeFile(index, html);
  return html;
}
