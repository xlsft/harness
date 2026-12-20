/**
 * Session sync (proto/harness/sync/v1/sync.proto, part 2): metadata + durable transcript.
 * Transcript entries are stored byte-exact, deduplicated by uuid, with a server-assigned seq.
 */
import { clone, create, equals, fromJson, toJson, type JsonValue } from "@bufbuild/protobuf";
import { and, asc, desc, eq, exists, gt, ilike, inArray, isNull, lt, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { PullRequestSchema, SessionInfoSchema, type PullRequest_State, type SessionInfo, type SessionStatus } from "../gen/harness/agent/v1/agent_pb.ts";
import { Mutex } from "../lib/async.ts";
import { ApiError } from "../lib/errors.ts";
import type { Principal } from "./devices.ts";
import { deleteSessionObjects } from "./objects.ts";

export type SessionRow = typeof schema.syncSession.$inferSelect;
export type EntryRow = typeof schema.syncSessionEntry.$inferSelect;

export interface SessionView {
  info: SessionInfo;
  promptBundleVersion: string;
  lastSeq: number;
  createdAt: string;
  lastActivityAt: string;
}

export interface EntryInput {
  uuid: string;
  parentUuid: string;
  type: string;
  timestamp: string;
  entryJson: string;
  /** Subagent id; "" for the main thread. */
  agentId: string;
}

export const MAX_ENTRIES = 500;
export const MAX_APPEND_BYTES = 4 << 20;
const SEARCH_TEXT_MAX = 16_384;
/** Session ids are UUID v4 (they double as the local JSONL file name). */
const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const sessionMutex = new Mutex();

export function sessionView(row: SessionRow): SessionView {
  return {
    info: fromJson(SessionInfoSchema, row.info as JsonValue, { ignoreUnknownFields: true }),
    promptBundleVersion: row.promptBundleVersion,
    lastSeq: row.lastSeq,
    createdAt: row.createdAt.toISOString(),
    lastActivityAt: row.lastActivityAt.toISOString(),
  };
}

/** Resolves an update path ("info.title", "prompt_bundle_version", "info") to what it changes. */
function resolvePath(path: string): { kind: "info" } | { kind: "field"; localName: string } | { kind: "bundle" } | { kind: "ignored" } {
  const p = path.trim();
  if (p === "prompt_bundle_version" || p === "promptBundleVersion") return { kind: "bundle" };
  if (p === "info") return { kind: "info" };
  if (["last_seq", "lastSeq", "created_at", "createdAt", "last_activity_at", "lastActivityAt"].includes(p)) return { kind: "ignored" };
  // SessionInfo fields always carry the "info." prefix.
  if (!p.startsWith("info.")) throw new ApiError("invalid_request", `Unknown update path ${path} (SessionInfo fields use the "info." prefix)`);
  const name = p.slice(5);
  const f = SessionInfoSchema.fields.find((x) => x.name === name || x.localName === name || x.jsonName === name);
  if (!f) throw new ApiError("invalid_request", `Unknown update path ${path}`);
  if (f.localName === "id") return { kind: "ignored" };
  return { kind: "field", localName: f.localName };
}

async function ownedSession(p: Principal, id: string, chatLinkId?: string): Promise<SessionRow> {
  const row = await getDb().query.syncSession.findFirst({ where: eq(schema.syncSession.id, id) });
  if (!row || row.userId !== p.user.id || row.chatLinkId !== (chatLinkId ?? null)) throw new ApiError("not_found", `Session ${id} not found`);
  return row;
}

export async function upsertSession(
  p: Principal,
  input: { info?: SessionInfo; promptBundleVersion: string },
  updatePaths: string[],
  chat?: { linkId: string; topic: string },
): Promise<SessionView> {
  const incoming = input.info;
  if (!incoming?.id) throw new ApiError("invalid_request", "session.info.id is required");
  if (!SESSION_ID_RE.test(incoming.id)) throw new ApiError("invalid_request", "Session id must be a UUID v4");
  const resolved = updatePaths.map(resolvePath);
  await ensureDb();

  return sessionMutex.run(async () => {
    const db = getDb();
    const s = schema.syncSession;
    const cur = await db.query.syncSession.findFirst({ where: eq(s.id, incoming.id) });
    if (cur && (cur.userId !== p.user.id || cur.chatLinkId !== (chat?.linkId ?? null))) throw new ApiError("permission", "The session belongs to another user");

    if (p.via === "session") {
      if (cur) {
        if (!sessionView(cur).info.noFolder || updatePaths.length !== 1 || !["info.title", "info.pinned", "info.unread", "info.archived"].includes(updatePaths[0]!)) {
          throw new ApiError("permission", "Only personal metadata of folderless chats can be changed here");
        }
        if (updatePaths[0] === "info.title" && (!incoming.title.trim() || incoming.title.length > 200)) throw new ApiError("invalid_request", "Invalid chat title");
      } else if (!incoming.noFolder || updatePaths.length) {
        throw new ApiError("permission", "A new folderless chat is required");
      }
    }
    let info: SessionInfo;
    let bundle = cur?.promptBundleVersion ?? "";
    if (!cur || resolved.length === 0) {
      info = p.via === "session"
        ? create(SessionInfoSchema, { id: incoming.id, title: incoming.title, model: incoming.model, noFolder: true })
        : clone(SessionInfoSchema, incoming);
      bundle = p.via === "session" ? "" : input.promptBundleVersion;
    } else {
      info = sessionView(cur).info;
      for (const r of resolved) {
        if (r.kind === "bundle") bundle = input.promptBundleVersion;
        else if (r.kind === "info") info = clone(SessionInfoSchema, incoming);
        else if (r.kind === "field") (info as unknown as Record<string, unknown>)[r.localName] = (incoming as unknown as Record<string, unknown>)[r.localName];
      }
    }
    info.id = incoming.id;
    // pull_request is also written by the server (VcsService links PRs to sessions). A client upload without
    // it keeps the stored one; clear it explicitly with the update path "info.pull_request".
    if (cur && !info.pullRequest && !resolved.some((r) => r.kind === "field" && r.localName === "pullRequest")) {
      info.pullRequest = sessionView(cur).info.pullRequest;
    }
    const now = new Date();
    if (!incoming.updatedAt || (cur && resolved.length && !resolved.some((r) => r.kind === "info" || (r.kind === "field" && r.localName === "updatedAt")))) {
      info.updatedAt = now.toISOString();
    }
    if (!cur && !info.deviceId && p.deviceId) {
      info.deviceId = p.deviceId;
      const dev = await db.query.device.findFirst({ where: eq(schema.device.id, p.deviceId) });
      if (dev && !info.deviceName) info.deviceName = dev.name;
    }
    const cols = {
      info: stripNul(toJson(SessionInfoSchema, info)) as object,
      title: stripNul(info.title),
      cwd: stripNul(info.cwd),
      repo: stripNul(info.repo),
      deviceId: stripNul(info.deviceId),
      status: info.status,
      archived: info.archived,
      promptBundleVersion: bundle,
    };
    let row: SessionRow;
    if (cur) {
      [row] = (await db.update(s).set(cols).where(eq(s.id, cur.id)).returning()) as [SessionRow];
    } else {
      [row] = (await db
        .insert(s)
        .values({ chatLinkId: chat?.linkId, chatTopic: chat?.topic, id: incoming.id, userId: p.user.id, lastSeq: 0, createdAt: now, lastActivityAt: now, ...cols })
        .returning()) as [SessionRow];
    }
    return sessionView(row);
  });
}

/** Text worth searching in one CC-format JSONL entry: message text blocks and summaries. */
export function extractSearchText(entryJson: string): string {
  let v: any;
  try {
    v = JSON.parse(entryJson);
  } catch {
    return "";
  }
  const parts: string[] = [];
  const push = (s: unknown) => {
    if (typeof s === "string" && s) parts.push(s);
  };
  if (v && typeof v === "object") {
    push(v.summary);
    const content = v.message?.content;
    if (typeof content === "string") push(content);
    else if (Array.isArray(content)) {
      for (const b of content) {
        if (b?.type === "text") push(b.text);
        else if (b?.type === "tool_result" && typeof b.content === "string") push(b.content);
      }
    }
  }
  return stripNul(parts.join("\n")).slice(0, SEARCH_TEXT_MAX);
}

/** Postgres text and jsonb cannot hold U+0000; drop it from strings copied out of client data. */
function stripNul<T>(v: T): T {
  if (typeof v === "string") return (v.includes("\0") ? v.replaceAll("\0", "") : v) as T;
  if (Array.isArray(v)) return v.map(stripNul) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [stripNul(k), stripNul(x)])) as T;
  return v;
}

function resolveChatContent(role: string, content: unknown) {
  if (typeof content === "string") return content;
  if (role !== "user" || !Array.isArray(content) || !content.length) throw new ApiError("invalid_request", "Invalid chat content");
  return content.map((item) => {
    if (item?.type === "text" && typeof item.text === "string") return { type: "text", text: item.text };
    const media = item?.source?.media_type;
    const data = item?.source?.data;
    const supported = item?.type === "image" ? ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(media)
      : item?.type === "document" && media === "application/pdf";
    if (!supported || item.source.type !== "base64" || typeof data !== "string" || !data || Buffer.from(data, "base64").toString("base64") !== data) {
      throw new ApiError("invalid_request", "Unsupported chat attachment");
    }
    return { type: item.type, title: typeof item.title === "string" ? item.title : undefined, source: { type: "base64", media_type: media, data } };
  });
}

export async function appendSessionEvents(p: Principal, sessionId: string, entries: EntryInput[], chatLinkId?: string) {
  if (!sessionId) throw new ApiError("invalid_request", "session_id is required");
  if (entries.length > MAX_ENTRIES) throw new ApiError("invalid_request", `At most ${MAX_ENTRIES} entries per call`);
  let bytes = 0;
  for (const e of entries) {
    if (!e.uuid || e.uuid.length > 128) throw new ApiError("invalid_request", "Every entry needs a uuid (max 128 chars)");
    if (!e.entryJson) throw new ApiError("invalid_request", `Entry ${e.uuid} has no entry_json`);
    if ((e.agentId ?? "").length > 128) throw new ApiError("invalid_request", "agent_id is too long");
    if (e.entryJson.includes("\0")) throw new ApiError("invalid_request", `Entry ${e.uuid} contains a NUL character`);
    bytes += Buffer.byteLength(e.entryJson, "utf8");
  }
  if (bytes > MAX_APPEND_BYTES) throw new ApiError("invalid_request", `Entries exceed ${MAX_APPEND_BYTES} bytes per call`);
  await ensureDb();

  return sessionMutex.run(async () => {
    const row = await ownedSession(p, sessionId, chatLinkId);
    if (!chatLinkId && p.via === "session") {
      if (!sessionView(row).info.noFolder) throw new ApiError("permission", "A folderless chat is required");
      for (const entry of entries) {
        if (entry.agentId || (entry.type !== "user" && entry.type !== "assistant")) throw new ApiError("permission", "Only chat messages can be appended");
        let content: unknown;
        try {
          content = JSON.parse(entry.entryJson)?.message?.content;
        } catch {
          throw new ApiError("invalid_request", "Invalid chat entry");
        }
        content = resolveChatContent(entry.type, content);
        entry.entryJson = JSON.stringify({
          uuid: entry.uuid, parentUuid: entry.parentUuid || null, type: entry.type, timestamp: entry.timestamp,
          sessionId, message: { role: entry.type, content },
        });
      }
    }
    return getDb().transaction(async (tx) => {
      const s = schema.syncSession;
      const e = schema.syncSessionEntry;
      // Row lock: lastSeq is read-modify-write (sessionMutex already serializes this process).
      const [cur] = (await tx.select().from(s).where(eq(s.id, sessionId)).for("update")) as [SessionRow];
      // Dedup key: (agent_id, uuid) within the session.
      const keyOf = (agentId: string, uuid: string) => JSON.stringify([agentId, uuid]);
      const uuids = [...new Set(entries.map((x) => x.uuid))];
      const existing = new Set<string>();
      for (let i = 0; i < uuids.length; i += 200) {
        const chunk = uuids.slice(i, i + 200);
        const rows = await tx
          .select({ uuid: e.uuid, agentId: e.agentId })
          .from(e)
          .where(and(eq(e.sessionId, sessionId), inArray(e.uuid, chunk)));
        for (const r of rows) existing.add(keyOf(r.agentId, r.uuid));
      }
      let seq = cur.lastSeq;
      let accepted = 0;
      let duplicates = 0;
      const values: (typeof e.$inferInsert)[] = [];
      for (const x of entries) {
        const k = keyOf(x.agentId ?? "", x.uuid);
        if (existing.has(k)) {
          duplicates++;
          continue;
        }
        existing.add(k);
        seq++;
        accepted++;
        values.push({
          sessionId,
          seq,
          uuid: x.uuid,
          agentId: x.agentId ?? "",
          parentUuid: x.parentUuid ?? "",
          type: x.type ?? "",
          timestamp: x.timestamp ?? "",
          entryJson: x.entryJson,
          searchText: chatLinkId ? "" : extractSearchText(x.entryJson),
        });
      }
      for (let i = 0; i < values.length; i += 50) await tx.insert(e).values(values.slice(i, i + 50));
      if (accepted) await tx.update(s).set({ lastSeq: seq, lastActivityAt: new Date() }).where(eq(s.id, sessionId));
      return { accepted, duplicates, lastSeq: seq };
    });
  });
}

/** The words of a query as prefixes that must all match, quoted so nothing in them is an operator. "" when nothing is left. */
export function allWordsQuery(text: string): string {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/['\\:&|!()<>*]/g, ""))
    .filter(Boolean)
    .slice(0, 16)
    .map((w) => `'${w}':*`)
    .join(" & ");
}

/**
 * Full-text search over the caller's transcripts: at most one hit per session, its most recent sessions first. Only
 * the caller's sessions are ever looked at.
 */
export async function searchTranscripts(p: Principal, query: string, limit = 0): Promise<{ sessionId: string; title: string; snippet: string; lastActivityAt: string }[]> {
  await ensureDb();
  const tsq = allWordsQuery(query);
  if (!tsq) throw new ApiError("invalid_request", "query is required");
  const n = Math.min(Math.max(limit || 30, 1), 100);
  const s = schema.syncSession;
  const e = schema.syncSessionEntry;
  const q = sql`to_tsquery('simple', ${tsq})`;
  const rows = await getDb()
    .selectDistinctOn([s.lastActivityAt, s.id], { sessionId: s.id, title: s.title, lastActivityAt: s.lastActivityAt, text: e.searchText })
    .from(e)
    .innerJoin(s, eq(s.id, e.sessionId))
    .where(and(isNull(s.chatLinkId), eq(s.userId, p.user.id), eq(s.archived, false), sql`to_tsvector('simple', ${e.searchText}) @@ ${q}`))
    .orderBy(desc(s.lastActivityAt), desc(s.id), asc(e.seq))
    .limit(n);
  return rows.map((r) => ({ sessionId: r.sessionId, title: r.title, snippet: transcriptSnippet(r.text, query), lastActivityAt: r.lastActivityAt.toISOString() }));
}

const SNIPPET_CONTEXT = 90;

/** The text around the query's first word, on one line. */
export function transcriptSnippet(text: string, query: string): string {
  const lower = text.toLowerCase();
  const at = Math.max(lower.indexOf(query.trim().split(/\s+/)[0]!.toLowerCase()), 0);
  const start = Math.max(at - SNIPPET_CONTEXT, 0);
  const end = Math.min(at + SNIPPET_CONTEXT * 2, text.length);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

export async function getSession(p: Principal, sessionId: string): Promise<SessionView> {
  if (!sessionId) throw new ApiError("invalid_request", "session_id is required");
  await ensureDb();
  return sessionView(await ownedSession(p, sessionId));
}

/** Deletes a session of the caller with its transcript (entries and PR links cascade) and its objects. */
export async function deleteSession(p: Principal, sessionId: string, chatLinkId?: string): Promise<void> {
  if (!sessionId) throw new ApiError("invalid_request", "session_id is required");
  await ensureDb();
  await sessionMutex.run(async () => {
    const s = schema.syncSession;
    const rows = await getDb()
      .delete(s)
      .where(and(eq(s.id, sessionId), eq(s.userId, p.user.id), chatLinkId ? eq(s.chatLinkId, chatLinkId) : isNull(s.chatLinkId), p.via === "session" ? sql`${s.info}->>'noFolder' = 'true'` : undefined))
      .returning({ id: s.id });
    if (!rows.length) throw new ApiError("not_found", `Session ${sessionId} not found`);
  });
  await deleteSessionObjects(p.user.id, sessionId).catch((err) => console.error("[harness] deleting the objects of a session failed; the sweep will retry", err));
}

export interface ListSessionsInput {
  repo?: string;
  cwd?: string;
  deviceId?: string;
  statuses?: SessionStatus[];
  query?: string;
  includeArchived?: boolean;
  pageSize?: number;
  pageToken?: string;
}

/** ILIKE pattern matching `q` as a literal substring (backslash is the default LIKE escape in Postgres). */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function decodeToken(token: string): { t: number; id: string } {
  try {
    const v = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    if (typeof v.t === "number" && typeof v.id === "string") return v;
  } catch {
    // fall through
  }
  throw new ApiError("invalid_request", "Invalid page_token");
}

export async function listSessions(p: Principal, f: ListSessionsInput): Promise<{ sessions: SessionView[]; nextPageToken: string }> {
  await ensureDb();
  const s = schema.syncSession;
  const e = schema.syncSessionEntry;
  const size = Math.min(Math.max(f.pageSize || 50, 1), 200);
  const conds: (SQL | undefined)[] = [isNull(s.chatLinkId), eq(s.userId, p.user.id)];
  if (p.via === "session") conds.push(sql`${s.info}->>'noFolder' = 'true'`);
  if (f.repo) conds.push(eq(s.repo, f.repo));
  if (f.cwd) conds.push(eq(s.cwd, f.cwd));
  if (f.deviceId) conds.push(eq(s.deviceId, f.deviceId));
  if (f.statuses?.length) conds.push(inArray(s.status, f.statuses));
  if (!f.includeArchived) conds.push(eq(s.archived, false));
  const q = f.query?.trim();
  if (q) {
    // Case-insensitive substring search. ILIKE cannot use a btree index; a pg_trgm GIN index can be added
    // when transcripts get large.
    const pat = likePattern(q);
    const like = (col: AnyColumn) => ilike(col, pat);
    conds.push(
      or(
        like(s.title),
        like(s.cwd),
        like(s.repo),
        exists(
          getDb()
            .select({ one: sql`1` })
            .from(e)
            .where(and(eq(e.sessionId, s.id), like(e.searchText))),
        ),
      ),
    );
  }
  if (f.pageToken) {
    const t = decodeToken(f.pageToken);
    const at = new Date(t.t);
    conds.push(or(lt(s.lastActivityAt, at), and(eq(s.lastActivityAt, at), lt(s.id, t.id))));
  }
  const rows = await getDb()
    .select()
    .from(s)
    .where(and(...conds))
    .orderBy(desc(s.lastActivityAt), desc(s.id))
    .limit(size + 1);
  const page = rows.slice(0, size);
  const last = page.at(-1);
  const prompts = await firstPrompts(page.filter((r) => !r.title).map((r) => r.id));
  return {
    sessions: page.map((r) => {
      const v = sessionView(r);
      // A session that never got a title (a headless run, say) is labelled by its first message.
      if (!r.title && prompts.has(r.id)) v.info.title = prompts.get(r.id)!;
      return v;
    }),
    nextPageToken: rows.length > size && last ? Buffer.from(JSON.stringify({ t: last.lastActivityAt.getTime(), id: last.id })).toString("base64url") : "",
  };
}

const PROMPT_TITLE_CHARS = 80;

/** The first user message of each session (main thread), as a one-line label. */
async function firstPrompts(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const e = schema.syncSessionEntry;
  const rows = await getDb()
    .selectDistinctOn([e.sessionId], { sessionId: e.sessionId, text: e.searchText })
    .from(e)
    .where(and(inArray(e.sessionId, ids), eq(e.agentId, ""), eq(e.type, "user"), sql`${e.searchText} <> ''`))
    .orderBy(e.sessionId, e.seq);
  for (const r of rows) {
    const line = r.text.replace(/\s+/g, " ").trim();
    if (line) out.set(r.sessionId, line.length > PROMPT_TITLE_CHARS ? `${line.slice(0, PROMPT_TITLE_CHARS - 1)}…` : line);
  }
  return out;
}

/** Entries of one thread (the main thread for agentId "", otherwise that subagent), in seq order. */
export async function getSessionTranscript(p: Principal, sessionId: string, afterSeq: number, pageSize?: number, agentId = "", chatLinkId?: string) {
  if (!sessionId) throw new ApiError("invalid_request", "session_id is required");
  await ensureDb();
  const row = await ownedSession(p, sessionId, chatLinkId);
  if (p.via === "session" && (agentId || !sessionView(row).info.noFolder)) throw new ApiError("permission", "A folderless chat is required");
  const e = schema.syncSessionEntry;
  const size = Math.min(Math.max(pageSize || 500, 1), 2000);
  const rows = await getDb()
    .select()
    .from(e)
    .where(and(eq(e.sessionId, sessionId), eq(e.agentId, agentId), gt(e.seq, Math.max(0, Math.floor(afterSeq)))))
    .orderBy(asc(e.seq))
    .limit(size + 1);
  return { entries: rows.slice(0, size), hasMore: rows.length > size };
}

export interface SessionPullRequest {
  url: string;
  number: number;
  state: PullRequest_State;
}

/**
 * Sets info.pull_request of a session (server-side PR linking, VcsService). Returns true when it changed.
 * Does not touch last_activity_at.
 */
export async function setSessionPullRequest(sessionId: string, pr: SessionPullRequest): Promise<boolean> {
  await ensureDb();
  return sessionMutex.run(async () => {
    const db = getDb();
    const s = schema.syncSession;
    const cur = await db.query.syncSession.findFirst({ where: eq(s.id, sessionId) });
    if (!cur || cur.chatLinkId) return false;
    const info = sessionView(cur).info;
    const next = create(PullRequestSchema, { url: pr.url, number: pr.number, state: pr.state });
    if (info.pullRequest && equals(PullRequestSchema, info.pullRequest, next)) return false;
    info.pullRequest = next;
    info.updatedAt = new Date().toISOString();
    await db.update(s).set({ info: stripNul(toJson(SessionInfoSchema, info)) as object }).where(eq(s.id, sessionId));
    return true;
  });
}
