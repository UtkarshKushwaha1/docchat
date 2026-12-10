import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config.ts";

/** Files are stored under per-user directories with random names; the original filename lives only in the DB. */
export async function saveFile(userId: string, data: Buffer): Promise<string> {
  const rel = path.join(userId, `${crypto.randomUUID()}.bin`);
  const abs = path.join(config.storageDir, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, data, { mode: 0o600 });
  return rel;
}

export function resolveStored(rel: string): string {
  const abs = path.resolve(config.storageDir, rel);
  if (!abs.startsWith(config.storageDir + path.sep)) throw new Error("Invalid storage path");
  return abs;
}

export async function readFile(rel: string): Promise<Buffer> {
  return fs.readFile(resolveStored(rel));
}

export async function deleteFile(rel: string | null | undefined) {
  if (!rel) return;
  await fs.rm(resolveStored(rel), { force: true });
}

export function sha256(data: Buffer) {
  return crypto.createHash("sha256").update(data).digest("hex");
}
