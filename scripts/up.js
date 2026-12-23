// One command for the local app: the server, the Kronos sidecar when
// EPHEMERIS_KRONOS is on and none answers yet, and with --dev Vite's dev
// server for the GUI. Ctrl-C stops them all, and so does any one of them
// stopping, so nothing is left holding a port.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { loadConfig } from "../src/config.js";

const root = fileURLToPath(new URL("..", import.meta.url));
if (existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`);
const config = loadConfig();

// Every argument but --dev goes to the server, so --port moves it off a busy one.
// Vite's proxy follows it there (vite.config.js).
const { port } = parseArgs({ args: process.argv.slice(2), options: { port: { type: "string" } }, strict: false }).values;
if (port) process.env.EPHEMERIS_API_PORT = port;
const jobs = [["src/cli.js", "serve", ...process.argv.slice(2).filter((a) => a !== "--dev")]];
const sidecarUp = await fetch(`${config.kronosUrl}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
if (config.kronos && !sidecarUp) jobs.push(["src/cli.js", "kronos"]);
if (process.argv.includes("--dev")) jobs.push(["node_modules/vite/bin/vite.js"]);

const children = jobs.map((args) => spawn(process.execPath, args, { cwd: root, stdio: "inherit" }));
function stop(code) {
  process.exitCode ??= code;
  for (const child of children) child.kill();
}
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop(0));
