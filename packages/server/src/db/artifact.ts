import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "../env.ts";

const PUBLIC_LIMIT = 1024 ** 3;
const PUBLIC_FILES = 10000;

function directory(id: string) {
  if (!/^art_[a-zA-Z0-9_-]+$/.test(id)) throw new Error("Invalid artifact storage ID");
  return join(config().dataDir, "artifacts", id);
}

/**
 * Open one context for a synchronous operation while the caller holds the artifact row lock.
 * @param id Server-generated artifact ID.
 * @param context Digest of the audience and the server-selected identity.
 * @param create Whether this operation can create the file.
 * @param run Operation receiving the connection, or undefined for a missing read.
 * @returns The operation's result.
 */
export function withArtifactDatabase<T>(id: string, context: string, create: boolean, run: (db?: DatabaseSync) => T): T {
  if (!/^[a-f0-9]{64}$/.test(context)) throw new Error("Invalid artifact context");
  const dir = directory(id);
  const file = join(dir, context + ".sqlite");
  if (!existsSync(file)) {
    if (!create) return run();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(file);
  try {
    if (create) db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID");
    return run(db);
  } finally {
    db.close();
  }
}

/** @returns Whether the public contexts under this artifact ID can grow by the given byte count. */
export function canGrowArtifact(id: string, bytes: number): boolean {
  const dir = directory(id);
  if (!existsSync(dir)) return true;
  const files = readdirSync(dir);
  if (files.length >= PUBLIC_FILES) return false;
  return files.reduce((size, file) => size + statSync(join(dir, file)).size, bytes) < PUBLIC_LIMIT;
}

/** Remove all context files belonging to a deleted server artifact ID. */
export function removeArtifactDatabases(id: string) {
  rmSync(directory(id), { recursive: true, force: true });
}
