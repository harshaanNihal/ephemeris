import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, utimes, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { tryLock, withLock } from "../src/lock.js";

const place = async () => join(await mkdtemp(join(tmpdir(), "ephemeris-lock-")), "file.lock");

test("a holder that works longer than the stale time keeps its lock", async () => {
  const lock = await place();
  let stolen = false;
  const holding = withLock(lock, 1000, () => sleep(2500));
  await sleep(50);
  while (!(await Promise.race([holding.then(() => true), sleep(100).then(() => false)]))) {
    const release = await tryLock(lock, 1000);
    if (release) {
      stolen = true;
      await release();
    }
  }
  assert.equal(stolen, false);
});

test("a lock whose process has exited is taken over at once, and an old ownerless one too", async () => {
  const lock = await place();
  const pid = Number(execFileSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"]).toString());
  await mkdir(lock);
  await writeFile(join(lock, "owner.json"), JSON.stringify({ pid, host: hostname() }));
  const release = await tryLock(lock, 60_000);
  assert.ok(release, "the dead holder's lock is free");
  assert.equal(await tryLock(lock, 60_000), null, "and now it is ours");
  await release();

  const old = await place();
  await mkdir(old);
  assert.equal(await tryLock(old, 60_000), null, "a fresh lock with no owner is respected");
  const then = new Date(Date.now() - 120_000);
  await utimes(old, then, then);
  const taken = await tryLock(old, 60_000);
  assert.ok(taken, "an untouched one is stale");
  await taken();
});

test("a lock whose holder has not finished writing its name is held, not an error", async () => {
  const lock = await place();
  await mkdir(lock, { recursive: true });
  await writeFile(join(lock, "owner.json"), "");
  assert.equal(await tryLock(lock, 60_000), null);
});
