import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The GUI lives in gui/ and builds to gui/dist, which `ephemeris serve` serves
// and `ephemeris export` copies. Relative asset paths let the same build run
// from the local server or a published page.
// claude.ai refuses a page whose files hold certain literal characters (marked
// ships a U+FFFD), so the bundle spells every non-ASCII character as a \u
// escape, which means the same thing in strings, templates and regexes.
const asciiOnly = {
  name: "ascii-only",
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type === "chunk") file.code = file.code.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
    }
  },
};

export default defineConfig({
  root: "gui",
  base: "./",
  plugins: [react(), asciiOnly],
  build: { outDir: "dist", emptyOutDir: true },
  server: { proxy: { "/api": "http://127.0.0.1:4900" } },
});
