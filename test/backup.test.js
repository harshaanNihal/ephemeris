import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backupHome, restoreHome } from "../src/backup.js";

const git = (dir, ...args) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args]);

test("a backup holds the data folder's whole history, readable only with its passphrase", async () => {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-home-"));
  git(home, "init", "-q");
  await writeFile(join(home, "call.json"), '{"rating":"Sell"}');
  git(home, "add", "-A");
  git(home, "commit", "-q", "-m", "run: TCS.NS 2026-11-06");
  const offsite = await mkdtemp(join(tmpdir(), "ephemeris-offsite-"));
  const file = await backupHome(home, offsite, "correct horse", "2026-11-06");
  assert.equal(file, join(offsite, "ephemeris-2026-11-06.bundle.enc"));
  assert.ok(!(await readFile(file)).includes("Sell"), "the rating is not readable in the file");

  const into = join(await mkdtemp(join(tmpdir(), "ephemeris-restored-")), "home");
  await restoreHome(file, into, "correct horse");
  assert.equal(await readFile(join(into, "call.json"), "utf8"), '{"rating":"Sell"}');
  assert.match(git(into, "log", "--oneline").toString(), /run: TCS\.NS 2026-11-06/);

  await assert.rejects(restoreHome(file, join(into, "again"), "wrong"), /passphrase is wrong or the backup has been changed/);
  const tampered = await readFile(file);
  tampered[tampered.length - 1] ^= 1;
  await writeFile(file, tampered);
  await assert.rejects(restoreHome(file, join(into, "again"), "correct horse"), /has been changed/);
  await assert.rejects(backupHome(home, offsite, "", "2026-11-07"), /EPHEMERIS_BACKUP_PASSPHRASE/);
});
