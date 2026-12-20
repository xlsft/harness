import { and, asc, gt, ilike, or, sql } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { ApiError } from "../lib/errors.ts";

const PAGE_DEFAULT = 50;
const PAGE_MAX = 100;

/** Searches assignable identities without exposing roles, emails or membership lists.
 * @param kind Directory to search.
 * @param query Literal substring of a display name or login.
 * @param size Requested page size, zero for the default.
 * @param after Last directory ID returned on the previous page.
 * @returns A bounded page ordered by immutable ID.
 */
export async function listAccessTargets(kind: "user" | "group", query: string, size: number, after: string) {
  if (after.length > 256 || query.length > 256) throw new ApiError("invalid_request", "Invalid directory query");
  await ensureDb();
  const db = getDb();
  const limit = Math.min(size || PAGE_DEFAULT, PAGE_MAX);
  const match = "%" + query.trim().replace(/[\\%_]/g, "\\$&") + "%";
  const u = schema.user;
  const g = schema.directoryGroup;
  const rows = kind === "user"
    ? await db.select({ id: u.id, name: u.name, username: sql<string>`coalesce(${u.username}, '')` })
        .from(u).where(and(gt(u.id, after), sql`${u.banned} is not true`, or(ilike(u.name, match), ilike(u.username, match))))
        .orderBy(asc(u.id)).limit(limit + 1)
    : await db.select({ id: g.id, name: g.name }).from(g)
        .where(and(gt(g.id, after), ilike(g.name, match))).orderBy(asc(g.id)).limit(limit + 1);
  return { targets: rows.slice(0, limit), nextPageToken: rows.length > limit ? rows[limit - 1]!.id : "" };
}
