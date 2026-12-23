// A directory as a lock: mkdir either creates it or fails, across processes.
// Every file Ephemeris edits in place (the memory log, the paper book) is
// read, changed and replaced; two writers at once would each read the old file
// and the later rename would drop the other's change.
//
// The holder writes its pid into the lock and touches it while it works, so a
// slow holder keeps its lock however long it takes, and a lock whose holder
// has died (a crash, Ctrl-C) is taken over at once.

import { mkdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const OWNER = "owner.json";

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// Stale once its holder on this machine has exited, or once nothing has
// touched it for staleMs (a holder elsewhere, or one from before owners).
async function stale(lock, staleMs) {
  const file = join(lock, OWNER);
  // The holder may be between creating this file and filling it: no owner yet.
  const owner = await readFile(file, "utf8").then(JSON.parse).catch(() => null);
  if (owner?.host === hostname() && Number.isInteger(owner.pid) && !alive(owner.pid)) return true;
  const touched = await stat(owner ? file : lock).then((s) => s.mtimeMs, () => Date.now());
  return Date.now() - touched > staleMs;
}

// The lock, or null while someone else holds it. The answer releases it.
export async function tryLock(lock, staleMs) {
  await mkdir(dirname(lock), { recursive: true });
  try {
    await mkdir(lock);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (!(await stale(lock, staleMs))) return null;
    await rm(lock, { recursive: true, force: true });
    try {
      await mkdir(lock);
    } catch {
      return null;
    }
  }
  const file = join(lock, OWNER);
  await writeFile(file, JSON.stringify({ pid: process.pid, host: hostname() }));
  const beat = setInterval(() => {
    const now = new Date();
    utimes(file, now, now).catch(() => {});
  }, Math.max(250, staleMs / 4));
  beat.unref();
  return async () => {
    clearInterval(beat);
    await rm(lock, { recursive: true, force: true }).catch(() => {});
  };
}

// Waits for the lock, runs fn, and lets go even when fn throws.
export async function withLock(lock, staleMs, fn) {
  let release;
  while (!(release = await tryLock(lock, staleMs))) await sleep(20);
  try {
    return await fn();
  } finally {
    await release();
  }
}
