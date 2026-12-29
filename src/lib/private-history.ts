import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { privatePlay, type PrivatePlay, type PrivateSummary } from "./private-play";

const version = Buffer.from("LI01");
function key() {
  const value = process.env.TOKEN_ENCRYPTION_KEY || "";
  const bytes = Buffer.from(value, "base64");
  if (bytes.length !== 32 || bytes.toString("base64") !== value) throw new Error("Invalid encryption key");
  return bytes;
}

export function seal(plays: PrivatePlay[]) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(version);
  const body = Buffer.concat([cipher.update(JSON.stringify(plays)), cipher.final()]);
  return Buffer.concat([version, nonce, cipher.getAuthTag(), body]);
}

export function unseal(raw: Buffer): PrivatePlay[] {
  if (!raw.subarray(0,4).equals(version)) throw new Error("Unknown format");
  const cipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(4,16));
  cipher.setAAD(version);
  cipher.setAuthTag(raw.subarray(16,32));
  const plain = Buffer.concat([cipher.update(raw.subarray(32)), cipher.final()]);
  return JSON.parse(plain.toString("utf8"));
}

export function localHistory(incoming: unknown[], directory = join(process.cwd(),".listening-private")): PrivateSummary {
  key();
  mkdirSync(directory, {recursive:true,mode:0o700});
  const file = join(directory,"history.bin");
  const lock = join(directory,"history.lock");
  if (incoming.length) writeFileSync(lock, "", { flag:"wx", mode:0o600 });
  try {
    let plays: PrivatePlay[] = [];
    try { plays = unseal(readFileSync(file)); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
    const seen = new Set(plays.map(p => p.trackId + p.playedAt));
    const before = plays.length;
    for (const row of incoming) {
      const play = privatePlay(row);
      const id = play.trackId + play.playedAt;
      if (!seen.has(id)) { seen.add(id); plays.push(play); }
    }
    if (plays.length > 250000) throw new Error("Local history capacity reached");
    if (plays.length > before) {
      plays.sort((a,b) => b.playedAt.localeCompare(a.playedAt));
      const temp = file + "." + randomBytes(8).toString("hex");
      writeFileSync(temp, seal(plays), {flag:"wx",mode:0o600});
      renameSync(temp,file);
    }
    const counts = new Map<string,number>();
    for (const p of plays) counts.set(p.artistName,(counts.get(p.artistName) || 0) + 1);
    return {count:plays.length, added:plays.length-before, recent:plays.slice(0,10),
      artists:[...counts].sort((a,b) => b[1]-a[1]).slice(0,5)};
  } finally {
    if (incoming.length) unlinkSync(lock);
  }
}
