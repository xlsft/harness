/**
 * Artifacts: pages and files published from sessions (the ArtifactPublish tool), listed on the Artifacts screen. Private
 * to the owner until shared with the server's other users. The bytes are object store rows of kind "artifact" with no
 * session, so they outlive the session that made them and count against the owner's quota.
 *
 * What protects the app from a page is on the bytes themselves: every answer carries a CSP `sandbox` without
 * allow-same-origin, so a page runs in an opaque origin however it is reached, a frame or a pasted link, and it has no
 * network to send anything anywhere.
 */
import { and, desc, eq, ilike, inArray, like, ne, or, sql } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { config } from "../env.ts";
import { mintDataToken } from "../lib/artifact-token.ts";
import { ApiError } from "../lib/errors.ts";
import { newId } from "../lib/ids.ts";
import { injectHarness } from "./artifact-script.ts";
import type { Principal } from "./devices.ts";
import { addObjectRecord, deleteObjectRecords, openObject, putObject, readObjectBytes, statObjectOf } from "./objects.ts";

export type ArtifactVisibility = "private" | "shared" | "public";
export type ArtifactKindName = "page" | "markdown" | "text" | "image" | "pdf" | "file";

type ArtifactRow = typeof schema.artifact.$inferSelect;
type VersionRow = typeof schema.artifactVersion.$inferSelect;

export interface ArtifactView {
  row: ArtifactRow;
  version: VersionRow;
  kind: ArtifactKindName;
  mine: boolean;
  ownerName: string;
}

const TITLE_MAX = 200;
const NAME_MAX = 255;
/** The most of a text file GetArtifact returns inline. */
const TEXT_INLINE_MAX = 512 << 10;
/** The most a catalog preview may weigh. */
const THUMBNAIL_MAX = 512 << 10;

/** Types shown as what they are in the viewer; the rest is a download. */
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp", "image/svg+xml"]);
const TEXT_EXTENSIONS = new Set(["txt", "log", "csv", "tsv", "json", "yaml", "yml", "toml", "xml", "js", "ts", "py", "go", "rs", "sh", "css", "sql"]);
const TYPE_BY_EXTENSION: Record<string, string> = {
  html: "text/html",
  htm: "text/html",
  md: "text/markdown",
  markdown: "text/markdown",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

function bareType(contentType: string): string {
  return contentType.split(";")[0]!.trim().toLowerCase();
}

/** The file's type: its extension decides when it has a known one, since that is what the publisher chose to call it. */
export function artifactType(name: string, contentType: string): string {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return TYPE_BY_EXTENSION[ext] ?? (TEXT_EXTENSIONS.has(ext) ? "text/plain" : bareType(contentType) || "application/octet-stream");
}

export function artifactKind(type: string): ArtifactKindName {
  const t = bareType(type);
  if (t === "text/html" || t === "application/xhtml+xml") return "page";
  if (t === "text/markdown") return "markdown";
  if (IMAGE_TYPES.has(t)) return "image";
  if (t === "application/pdf") return "pdf";
  if (t.startsWith("text/") || t === "application/json") return "text";
  return "file";
}

/**
 * The policy of every answer: scripts may run, in an opaque origin (no allow-same-origin), with nothing to reach: no
 * cookies, no storage of the app, no requests. Inline code and data: URLs are all a published page can use.
 */
export const ARTIFACT_CSP =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

function attachmentName(name: string): string {
  return name.replace(/[^\w.\- ]/g, "_").slice(0, NAME_MAX) || "artifact";
}

/** Response headers for one version. A file the viewer does not show comes back as opaque bytes. */
export function artifactHeaders(v: Pick<VersionRow, "contentType" | "name" | "sha256">, download: boolean): Record<string, string> {
  const type = bareType(v.contentType);
  const kind = artifactKind(type);
  const inline = !download && kind !== "file";
  const served: Record<ArtifactKindName, string> = {
    page: "text/html; charset=utf-8",
    markdown: "text/plain; charset=utf-8",
    text: "text/plain; charset=utf-8",
    image: type,
    pdf: type,
    file: "application/octet-stream",
  };
  const headers: Record<string, string> = {
    "content-type": served[kind],
    "content-disposition": `${inline ? "inline" : "attachment"}; filename="${attachmentName(v.name)}"`,
    "content-security-policy": ARTIFACT_CSP,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "cross-origin",
    // Sharing can be taken back: nothing may keep the bytes past that.
    "cache-control": "private, no-store",
    etag: `"${v.sha256}"`,
  };
  return headers;
}

function checkTitle(title: string): string {
  const t = title.trim();
  if (!t) throw new ApiError("invalid_request", "title is required");
  if (t.length > TITLE_MAX) throw new ApiError("invalid_request", `Titles have at most ${TITLE_MAX} characters`);
  return t;
}

async function versionOf(id: string, number: number): Promise<VersionRow | undefined> {
  const v = schema.artifactVersion;
  return getDb().query.artifactVersion.findFirst({ where: and(eq(v.artifactId, id), eq(v.number, number)) });
}

async function ownerNames(rows: ArtifactRow[], me: string): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((r) => r.ownerId).filter((id) => id !== me))];
  if (!ids.length) return new Map();
  const u = schema.user;
  const users = await getDb().select({ id: u.id, name: u.name }).from(u).where(inArray(u.id, ids));
  return new Map(users.map((x) => [x.id, x.name]));
}

function view(row: ArtifactRow, version: VersionRow, me: string, names: Map<string, string>): ArtifactView {
  const mine = row.ownerId === me;
  return { row, version, kind: artifactKind(version.contentType), mine, ownerName: mine ? "" : (names.get(row.ownerId) ?? "") };
}

/** Direct content links distinguish denied access from missing files. RPC lookups hide inaccessible records. */
async function readable(p: Principal | null, id: string, target: "metadata" | "content" = "metadata"): Promise<ArtifactRow> {
  if (!id) throw new ApiError("invalid_request", "id is required");
  await ensureDb();
  const row = await getDb().query.artifact.findFirst({ where: eq(schema.artifact.id, id) });
  const allowed = row && (row.visibility === "public" || (p && (row.ownerId === p.user.id || row.visibility === "shared")));
  if (row && !allowed && target === "content") throw new ApiError("permission", "You do not have access to this artifact");
  if (!allowed) throw new ApiError("not_found", `Artifact ${id} not found`);
  return row;
}

/**
 * Load the server viewer without exposing version bytes or private metadata to a denied caller.
 * @param p Viewer identity, absent for anonymous links.
 * @param id Requested artifact.
 * @returns Metadata and version numbers visible to this reader.
 */
export async function artifactPage(p: Principal | null, id: string) {
  const row = await readable(p, id, "content");
  const v = schema.artifactVersion;
  const versions = await getDb().select({ number: v.number }).from(v).where(eq(v.artifactId, id)).orderBy(desc(v.number));
  return { row, versions, mine: row.ownerId === p?.user.id };
}

async function owned(p: Principal, id: string): Promise<ArtifactRow> {
  const row = await readable(p, id);
  // Someone else's shared artifact is visible but not theirs to change.
  if (row.ownerId !== p.user.id) throw new ApiError("permission", "Only the owner can change an artifact");
  return row;
}

export interface PublishInput {
  artifact_id: string;
  title: string;
  sha256: string;
  name: string;
  content_type: string;
  session_id: string;
}

export async function publishArtifact(p: Principal, input: PublishInput): Promise<{ view: ArtifactView; unchanged: boolean }> {
  await ensureDb();
  const owner = p.user.id;
  const name = input.name.trim();
  if (name.length > NAME_MAX) throw new ApiError("invalid_request", `Names have at most ${NAME_MAX} characters`);
  const object = await statObjectOf(owner, input.sha256);
  if (!object) throw new ApiError("failed_precondition", `Object ${input.sha256} is not uploaded`);
  const contentType = artifactType(name, input.content_type || object.contentType);
  const db = getDb();
  const a = schema.artifact;
  const v = schema.artifactVersion;
  const now = new Date();

  const record = () => addObjectRecord(owner, input.sha256, object.size, { session_id: "", kind: "artifact", name, content_type: contentType });

  if (!input.artifact_id) {
    const title = checkTitle(input.title);
    const id = newId("art");
    await record();
    const version: VersionRow = { artifactId: id, number: 1, sha256: input.sha256, name, contentType, size: object.size, createdAt: now };
    const row: ArtifactRow = { id, ownerId: owner, title, visibility: "private", sessionId: input.session_id, currentVersion: 1, indexable: false, thumbnailSha256: "", thumbnailOwnerId: null, thumbnailVersion: 0, createdAt: now, updatedAt: now };
    await db.transaction(async (tx) => {
      await tx.insert(a).values(row);
      await tx.insert(v).values(version);
    });
    return { view: view(row, version, owner, new Map()), unchanged: false };
  }

  const row = await owned(p, input.artifact_id);
  const current = await versionOf(row.id, row.currentVersion);
  const title = input.title.trim() ? checkTitle(input.title) : row.title;
  if (current && current.sha256 === input.sha256 && title === row.title) return { view: view(row, current, owner, new Map()), unchanged: true };
  if (current && current.sha256 === input.sha256) {
    const [renamed] = await db.update(a).set({ title, updatedAt: now }).where(eq(a.id, row.id)).returning();
    return { view: view(renamed!, current, owner, new Map()), unchanged: true };
  }
  await record();
  const number = row.currentVersion + 1;
  const version: VersionRow = { artifactId: row.id, number, sha256: input.sha256, name, contentType, size: object.size, createdAt: now };
  const updated = await db.transaction(async (tx) => {
    await tx.insert(v).values(version);
    const [r] = await tx.update(a).set({ title, currentVersion: number, updatedAt: now }).where(eq(a.id, row.id)).returning();
    return r!;
  });
  return { view: view(updated, version, owner, new Map()), unchanged: false };
}

export interface ListInput {
  filter: "all" | "mine" | "shared";
  query?: string;
  session_id?: string;
  page_size?: number;
  page_token?: string;
}

export async function listArtifacts(p: Principal, input: ListInput): Promise<{ artifacts: ArtifactView[]; next_page_token: string }> {
  await ensureDb();
  const a = schema.artifact;
  const v = schema.artifactVersion;
  const me = p.user.id;
  const size = Math.min(Math.max(input.page_size || 50, 1), 200);
  const offset = Number.parseInt(input.page_token || "0", 10);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new ApiError("invalid_request", "Invalid page_token");
  const scope = {
    mine: eq(a.ownerId, me),
    shared: and(inArray(a.visibility, ["shared", "public"]), ne(a.ownerId, me)),
    all: or(eq(a.ownerId, me), inArray(a.visibility, ["shared", "public"])),
  }[input.filter];
  const conds = [scope];
  const q = input.query?.trim();
  if (q) conds.push(ilike(a.title, `%${q.replace(/[\\%_]/g, "\\$&")}%`));
  // A session id means something to its owner only.
  if (input.session_id) conds.push(and(eq(a.ownerId, me), eq(a.sessionId, input.session_id)));
  const rows = await getDb()
    .select({ a, v })
    .from(a)
    .innerJoin(v, and(eq(v.artifactId, a.id), eq(v.number, a.currentVersion)))
    .where(and(...conds))
    .orderBy(desc(a.updatedAt), desc(a.id))
    .limit(size + 1)
    .offset(offset);
  const page = rows.slice(0, size);
  const names = await ownerNames(page.map((r) => r.a), me);
  return { artifacts: page.map((r) => view(r.a, r.v, me, names)), next_page_token: rows.length > size ? String(offset + size) : "" };
}

export async function getArtifact(p: Principal, id: string, versionNumber = 0): Promise<{ view: ArtifactView; versions: VersionRow[]; text: string }> {
  const row = await readable(p, id);
  const v = schema.artifactVersion;
  const versions = await getDb().select().from(v).where(eq(v.artifactId, id)).orderBy(desc(v.number));
  const current = versions.find((x) => x.number === row.currentVersion);
  if (!current) throw new ApiError("not_found", `Artifact ${id} not found`);
  const shown = versionNumber ? versions.find((x) => x.number === versionNumber) : current;
  if (!shown) throw new ApiError("not_found", `Artifact ${id} has no version ${versionNumber}`);
  let text = "";
  const kind = artifactKind(shown.contentType);
  if ((kind === "markdown" || kind === "text") && shown.size <= TEXT_INLINE_MAX) {
    const bytes = await readObjectBytes(row.ownerId, shown.sha256);
    if (bytes) text = new TextDecoder().decode(bytes);
  }
  const names = await ownerNames([row], p.user.id);
  return { view: view(row, current, p.user.id, names), versions, text };
}

export async function updateArtifact(p: Principal, id: string, patch: { title?: string; visibility?: ArtifactVisibility; indexable?: boolean }): Promise<ArtifactView> {
  const row = await owned(p, id);
  const a = schema.artifact;
  const set: Partial<ArtifactRow> = { updatedAt: new Date() };
  if (patch.title !== undefined) set.title = checkTitle(patch.title);
  if (patch.visibility !== undefined) set.visibility = patch.visibility;
  // Indexing is a public-page thing only: any other visibility clears it.
  const visibility = patch.visibility ?? row.visibility;
  if (patch.indexable !== undefined || patch.visibility !== undefined) set.indexable = visibility === "public" && (patch.indexable ?? row.indexable);
  const [updated] = await getDb().update(a).set(set).where(eq(a.id, row.id)).returning();
  const version = await versionOf(row.id, updated!.currentVersion);
  if (!version) throw new ApiError("not_found", `Artifact ${id} not found`);
  return view(updated!, version, p.user.id, new Map());
}

/** The catalog's screenshot of a version's page. Anyone who may read the artifact may leave one. */
export async function setArtifactThumbnail(p: Principal, id: string, versionNumber: number, jpeg: Uint8Array): Promise<ArtifactView> {
  if (jpeg.length === 0) throw new ApiError("invalid_request", "the thumbnail is empty");
  if (jpeg.length > THUMBNAIL_MAX) throw new ApiError("invalid_request", "the thumbnail is too large");
  if (!(jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg[2] === 0xff)) throw new ApiError("invalid_request", "the thumbnail must be a JPEG");
  const row = await readable(p, id);
  const version = await versionOf(row.id, versionNumber || row.currentVersion);
  if (!version) throw new ApiError("not_found", `Artifact ${id} has no version ${versionNumber}`);
  const object = await putObject(p.user.id, jpeg, { session_id: "", kind: "artifact", name: `thumbnail-${version.number}.jpg`, content_type: "image/jpeg" });
  const [updated] = await getDb()
    .update(schema.artifact)
    .set({ thumbnailSha256: object.sha256, thumbnailOwnerId: p.user.id, thumbnailVersion: version.number, updatedAt: new Date() })
    .where(eq(schema.artifact.id, row.id))
    .returning();
  const current = await versionOf(row.id, updated!.currentVersion);
  if (!current) throw new ApiError("not_found", `Artifact ${id} not found`);
  return view(updated!, current, p.user.id, new Map());
}

export async function deleteArtifact(p: Principal, id: string): Promise<void> {
  const row = await owned(p, id);
  const db = getDb();
  const a = schema.artifact;
  const v = schema.artifactVersion;
  const versions = await db.select({ sha256: v.sha256 }).from(v).where(eq(v.artifactId, id));
  await db.delete(a).where(eq(a.id, id));
  // Bytes another artifact of the owner's still shows stay.
  const shas = [...new Set(versions.map((x) => x.sha256))];
  const others = shas.length
    ? await db
        .selectDistinct({ sha256: v.sha256 })
        .from(v)
        .innerJoin(a, eq(a.id, v.artifactId))
        .where(and(eq(a.ownerId, row.ownerId), inArray(v.sha256, shas)))
    : [];
  const kept = new Set(others.map((x) => x.sha256));
  await deleteObjectRecords(row.ownerId, "artifact", shas.filter((s) => !kept.has(s)));
}

/** The artifact, for a page whose data token names the viewer by id only. */
async function dataReader(userId: string, id: string): Promise<ArtifactRow> {
  return readable(userId ? ({ user: { id: userId } } as Principal) : null, id);
}

export interface ArtifactDataItem {
  key: string;
  value: unknown;
}

const DATA_KEY_MAX = 200;
const DATA_VALUE_MAX = 256 << 10;
const DATA_KEYS_MAX = 1000;
const DATA_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
const DATA_PREFIX_RE = /^[A-Za-z0-9._:/-]*$/;

function checkDataKey(key: string): string {
  if (typeof key !== "string" || key.length === 0 || key.length > DATA_KEY_MAX || !DATA_KEY_RE.test(key)) {
    throw new ApiError("invalid_request", `Keys are 1-${DATA_KEY_MAX} characters of letters, digits, ".", "_", ":", "/" and "-"`);
  }
  return key;
}

function checkPrefix(prefix: string): string {
  if (prefix.length > DATA_KEY_MAX || !DATA_PREFIX_RE.test(prefix)) throw new ApiError("invalid_request", "Invalid prefix");
  return prefix;
}

/** The keys of an artifact's own database, under a prefix, in key order. */
export async function listArtifactData(userId: string, id: string, prefix = ""): Promise<ArtifactDataItem[]> {
  const row = await dataReader(userId, id);
  const p = checkPrefix(prefix);
  const d = schema.artifactData;
  const where = p ? and(eq(d.artifactId, row.id), like(d.key, `${p}%`)) : eq(d.artifactId, row.id);
  return getDb().select({ key: d.key, value: d.value }).from(d).where(where).orderBy(d.key);
}

export async function getArtifactData(userId: string, id: string, key: string): Promise<ArtifactDataItem | undefined> {
  const row = await dataReader(userId, id);
  const k = checkDataKey(key);
  const d = schema.artifactData;
  const [found] = await getDb().select({ key: d.key, value: d.value }).from(d).where(and(eq(d.artifactId, row.id), eq(d.key, k)));
  return found;
}

/** Writes one key. The value is JSON; an artifact holds at most DATA_KEYS_MAX keys of at most DATA_VALUE_MAX bytes. */
export async function setArtifactData(userId: string, id: string, key: string, value: unknown): Promise<void> {
  const row = await dataReader(userId, id);
  const k = checkDataKey(key);
  const json = JSON.stringify(value ?? null);
  if (json === undefined) throw new ApiError("invalid_request", "The value must be JSON");
  if (Buffer.byteLength(json, "utf8") > DATA_VALUE_MAX) throw new ApiError("invalid_request", "The value is too large");
  const d = schema.artifactData;
  const db = getDb();
  const [existing] = await db.select({ key: d.key }).from(d).where(and(eq(d.artifactId, row.id), eq(d.key, k)));
  if (!existing) {
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(d).where(eq(d.artifactId, row.id));
    if ((n?.n ?? 0) >= DATA_KEYS_MAX) throw new ApiError("invalid_request", `An artifact holds at most ${DATA_KEYS_MAX} keys`);
  }
  await db
    .insert(d)
    .values({ artifactId: row.id, key: k, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [d.artifactId, d.key], set: { value, updatedAt: new Date() } });
}

/** Deletes one key; true when there was one. */
export async function deleteArtifactData(userId: string, id: string, key: string): Promise<boolean> {
  const row = await dataReader(userId, id);
  const k = checkDataKey(key);
  const d = schema.artifactData;
  const gone = await getDb().delete(d).where(and(eq(d.artifactId, row.id), eq(d.key, k))).returning({ key: d.key });
  return gone.length > 0;
}

/** Answers GET and HEAD /api/artifacts/<id>/content. Anonymous callers reach a public artifact only. */
export async function serveArtifact(p: Principal | null, id: string, opts: { version: number; download: boolean; method: string; ifNoneMatch: string | null; thumbnail?: boolean }): Promise<Response> {
  const row = await readable(p, id, "content");
  // Crawlers may keep a public page only when the owner asked for it; everything else stays out of indexes.
  const robots: Record<string, string> = row.visibility === "public" && row.indexable ? {} : { "x-robots-tag": "noindex" };
  if (opts.thumbnail) {
    if (!row.thumbnailSha256) throw new ApiError("not_found", `Artifact ${id} has no thumbnail`);
    const body = await openObject(row.thumbnailOwnerId ?? row.ownerId, row.thumbnailSha256);
    if (!body) throw new ApiError("not_found", `Artifact ${id} has lost its thumbnail`);
    return new Response(body, { status: 200, headers: { "content-type": "image/jpeg", ...robots, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  }
  const version = await versionOf(row.id, opts.version || row.currentVersion);
  if (!version) throw new ApiError("not_found", `Artifact ${id} has no version ${opts.version}`);
  // A page carries its window.harness runtime and, when it is not public, a data token for the viewer. The injected
  // body differs from the stored bytes (and the token expires), so it is never cached and has no ETag.
  const inject = artifactKind(bareType(version.contentType)) === "page" && !opts.download;
  const headers: Record<string, string> = { ...artifactHeaders(version, opts.download), ...robots };
  if (inject) delete headers.etag;
  else if (opts.ifNoneMatch === headers.etag) return new Response(null, { status: 304, headers });
  headers["content-length"] = String(version.size);
  if (opts.method === "HEAD" || version.size === 0) return new Response(null, { status: 200, headers });
  const body = await openObject(row.ownerId, version.sha256);
  if (!body) throw new ApiError("not_found", `Artifact ${id} has lost its bytes`);
  if (!inject) return new Response(body, { status: 200, headers });
  const html = typeof body === "string" ? body : await new Response(body).text();
  const mode = row.visibility === "public" ? "local" : "remote";
  const token = mode === "remote" && p ? mintDataToken(row.id, p.user.id, true) : "";
  const out = injectHarness(html, {
    id: row.id,
    mode,
    token,
    base: `${config().publicUrl}/api/artifacts/${row.id}/data`,
  });
  headers["content-security-policy"] = pageCSP(mode);
  headers["content-length"] = String(Buffer.byteLength(out, "utf8"));
  return new Response(out, { status: 200, headers });
}

/** The artifact page's policy: scripts in an opaque origin; the data route only when the page keeps its data remotely. */
function pageCSP(mode: "local" | "remote"): string {
  if (mode === "local") return ARTIFACT_CSP;
  let origin = "";
  try {
    origin = new URL(config().publicUrl).origin;
  } catch {
    origin = "";
  }
  return ARTIFACT_CSP.replace("connect-src 'none'", origin ? `connect-src ${origin}` : "connect-src 'none'");
}

/** Number of artifacts of a user, for tests and reports. */
export async function countArtifacts(owner: string): Promise<number> {
  await ensureDb();
  const a = schema.artifact;
  const [r] = await getDb().select({ n: sql<number>`count(*)::int` }).from(a).where(eq(a.ownerId, owner));
  return r?.n ?? 0;
}
