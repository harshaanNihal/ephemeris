// A local history of the data folder (~/.ephemeris), kept only once the
// owner has run `git init` there. Nothing is pushed. A failed commit never
// fails a run: the next one picks the change up.

import { execFile } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const git = promisify(execFile);

export async function commitHome(home, message) {
  if (!existsSync(join(home, ".git"))) return false;
  try {
    // A lock names the process holding it, and a report still being written
    // is not a run yet; neither is part of the history.
    await git("git", ["-C", home, "add", "-A", "--", ".", ":(exclude,glob)**/*.lock/**", ":(exclude,glob)**/.*.partial/**"]);
    const staged = await git("git", ["-C", home, "diff", "--cached", "--quiet"]).then(() => false, (error) => error.code === 1);
    if (!staged) return false;
    await git("git", ["-C", home, "commit", "-q", "-m", message]);
    return true;
  } catch (error) {
    console.warn(`Ephemeris: could not commit ${home}: ${error.message.split("\n")[0]}`);
    return false;
  }
}

// An encrypted copy of that history somewhere off this disk (iCloud Drive, an
// external drive): the whole git history as one bundle, sealed with
// AES-256-GCM under a key scrypt derives from the user's passphrase. Without
// the passphrase the file reads as noise, so a synced folder never sees a
// rating. One file a day, replaced by a later backup that day.
const MAGIC = Buffer.from("EPHB1");
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const keyFor = (passphrase, salt) => scryptSync(passphrase, salt, 32, SCRYPT);

export async function backupHome(home, dir, passphrase, day) {
  if (!existsSync(join(home, ".git"))) throw new Error(`${home} has no history to back up; see "Symbols, journals, reports and history" in docs/guide.md`);
  if (!passphrase) throw new Error("set EPHEMERIS_BACKUP_PASSPHRASE in .env; without it a backup could not be read back");
  const work = await mkdtemp(join(tmpdir(), "ephemeris-backup-"));
  try {
    const bundle = join(work, "home.bundle");
    await git("git", ["-C", home, "bundle", "create", bundle, "--all"]);
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", keyFor(passphrase, salt), iv);
    const sealed = Buffer.concat([cipher.update(await readFile(bundle)), cipher.final()]);
    const file = join(dir, `ephemeris-${day}.bundle.enc`);
    await mkdir(dir, { recursive: true });
    await writeFile(`${file}.tmp`, Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), sealed]));
    await rename(`${file}.tmp`, file);
    return file;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// A backup opened and cloned into an empty folder; a wrong passphrase or a
// file changed since it was written fails the GCM check before git sees it.
export async function restoreHome(file, into, passphrase) {
  const raw = await readFile(file);
  if (!raw.subarray(0, 5).equals(MAGIC)) throw new Error(`${file} is not an Ephemeris backup`);
  const [salt, iv, tag, sealed] = [raw.subarray(5, 21), raw.subarray(21, 33), raw.subarray(33, 49), raw.subarray(49)];
  const decipher = createDecipheriv("aes-256-gcm", keyFor(passphrase ?? "", salt), iv);
  decipher.setAuthTag(tag);
  let bundle;
  try {
    bundle = Buffer.concat([decipher.update(sealed), decipher.final()]);
  } catch {
    throw new Error("the passphrase is wrong or the backup has been changed");
  }
  const work = await mkdtemp(join(tmpdir(), "ephemeris-restore-"));
  try {
    await writeFile(join(work, "home.bundle"), bundle);
    await git("git", ["clone", "-q", join(work, "home.bundle"), into]);
    return into;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
