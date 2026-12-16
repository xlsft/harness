import { eq } from "drizzle-orm";
import { ensureDb, getDb, schema, type Db } from "../db/index.ts";
import { canGrowArtifact, withArtifactDatabase } from "../db/artifact.ts";
import type { DataToken } from "../lib/artifact-token.ts";
import { ApiError } from "../lib/errors.ts";
import { sha256 } from "../lib/ids.ts";

type Operation = { op: "list"; prefix: string } | { op: "get" | "delete" | "set"; key: string; value?: unknown };
const DATA_KEYS_MAX = 1000;
const DATA_VALUE_MAX = 256 << 10;
const DATA_KEY_MAX = 200;

function context(visibility: string, subject: string) {
  return sha256(visibility === "shared" ? "shared" : visibility + ":" + subject);
}

// The row lock serializes first-use imports, quota checks, visibility changes and deletion.
async function locked(db: Db, id: string) {
  const [row] = await db.select().from(schema.artifact).where(eq(schema.artifact.id, id)).for("update");
  if (!row) throw new ApiError("not_found", "Artifact not found");
  return row;
}

async function importLegacy(db: Db, row: typeof schema.artifact.$inferSelect) {
  const table = schema.artifactData;
  const items = await db.delete(table).where(eq(table.artifactId, row.id)).returning();
  if (!items.length) return;
  // Public pages never wrote legacy rows. Keep any older values with their owner.
  const scope = context(row.visibility === "shared" ? "shared" : "private", row.ownerId);
  withArtifactDatabase(row.id, scope, true, (file) => {
    file!.exec("BEGIN IMMEDIATE");
    const insert = file!.prepare("INSERT OR IGNORE INTO kv VALUES (?, ?)");
    for (const item of items) insert.run(item.key, JSON.stringify(item.value));
    file!.exec("COMMIT");
  });
}

/** Import pre-SQLite rows under the artifact's original audience before changing access. */
export async function migrateArtifactData(id: string) {
  await getDb().transaction(async db => importLegacy(db, await locked(db, id)));
}

/**
 * @param token Verified data capability. No scope or filename comes from the operation.
 * @param operation Single JSON key operation or literal prefix lookup.
 * @returns A JSON response with one item, a sorted list or a write acknowledgement.
 */
export async function accessArtifactData(token: DataToken, operation: Operation) {
  const { artifactId: id, visibility, subject } = token;
  const key = operation.op === "list" ? operation.prefix : operation.key;
  const valid = operation.op === "list" ? /^[A-Za-z0-9._:/-]*$/ : /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
  if (key.length > DATA_KEY_MAX || !valid.test(key)) throw new ApiError("invalid_request", "Invalid key or prefix");
  const value = operation.op === "set" ? JSON.stringify(operation.value ?? null) : "";
  const size = Buffer.byteLength(value);
  if (size > DATA_VALUE_MAX) throw new ApiError("invalid_request", "The value is too large");
  await ensureDb();
  return getDb().transaction(async db => {
    const row = await locked(db, id);
    if (row.visibility !== visibility || (visibility === "private" && row.ownerId !== subject)) {
      throw new ApiError("permission", "Access changed. Reopen the artifact.");
    }
    if (visibility !== "public") await importLegacy(db, row);
    if (visibility === "public" && operation.op === "set" && !canGrowArtifact(id, size)) {
      throw new ApiError("quota_exceeded", "The artifact storage limit has been reached");
    }
    return withArtifactDatabase(id, context(visibility, subject), operation.op === "set", (file) => {
      switch (operation.op) {
        case "list": {
          const rows = file?.prepare("SELECT key, value FROM kv WHERE instr(key, ?) = 1 OR ? = '' ORDER BY key").all(key, key) ?? [];
          return { items: rows.map(item => ({ key: item.key, value: JSON.parse(String(item.value)) })) };
        }
        case "get": {
          const item = file?.prepare("SELECT value FROM kv WHERE key = ?").get(key);
          return { item: item ? { key, value: JSON.parse(String(item.value)) } : null };
        }
        case "delete":
          file?.prepare("DELETE FROM kv WHERE key = ?").run(key);
          break;
        case "set":
          if (!file!.prepare("SELECT 1 FROM kv WHERE key = ?").get(key) && Number(file!.prepare("SELECT count(*) AS n FROM kv").get()!.n) >= DATA_KEYS_MAX) {
            throw new ApiError("quota_exceeded", "This context holds at most 1000 keys");
          }
          file!.prepare("INSERT OR REPLACE INTO kv VALUES (?, ?)").run(key, value);
      }
      return { ok: true };
    });
  });
}
