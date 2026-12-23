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

// npm run dev passes its --port on as EPHEMERIS_API_PORT (scripts/up.js).
const api = `http://127.0.0.1:${process.env.EPHEMERIS_API_PORT || 4900}`;
// The desk refuses a POST whose Origin is not its own, and the dev page's is
// Vite's. Only that one, on this machine, is rewritten: another site's reaches the desk as it
// was, and is refused.
const ownOrigin = (proxy) => proxy.on("proxyReq", (proxyReq, req) => {
  if (/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host) && req.headers.origin === `http://${req.headers.host}`) proxyReq.setHeader("origin", api);
});

export default defineConfig({
  root: "gui",
  base: "./",
  plugins: [react(), asciiOnly],
  build: { outDir: "dist", emptyOutDir: true },
  server: { proxy: { "/api": { target: api, changeOrigin: true, configure: ownOrigin } } },
});
