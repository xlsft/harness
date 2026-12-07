/**
 * The small database of a published page (window.harness.db).
 *
 *   GET  /api/artifacts/:id/data?token=…&key=K        one item (null when missing)
 *   GET  /api/artifacts/:id/data?token=…&prefix=P     the items under a prefix
 *   POST /api/artifacts/:id/data?token=…              {op:"set"|"delete", key, value}
 *
 * The token (lib/artifact-token.ts) names the artifact and the viewer; access is re-checked against the artifact on
 * every call, so taking sharing back also takes the data away. The page runs in an opaque origin with no cookies, so
 * the token is the credential: it travels in the query, a GET and a text/plain POST are simple requests (no
 * preflight), and the answer is open to any origin. Public pages keep their data in the viewer's browser instead and
 * never call this route.
 */
import { defineHandler, type H3Event } from "h3";
import { readDataToken } from "../../lib/artifact-token.ts";
import { ApiError, asApiError } from "../../lib/errors.ts";
import { deleteArtifactData, getArtifactData, listArtifactData, setArtifactData } from "../../services/artifacts.ts";
import { json, param } from "../util.ts";

const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

// A value is at most 256 KiB; leave room for the JSON around it.
const MAX_BODY = (256 << 10) + 4096;

async function handle(event: H3Event) {
  if (event.req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const id = param(event, "id");
  const claims = readDataToken(event.url.searchParams.get("token") ?? "");
  if (!claims || claims.artifactId !== id) throw new ApiError("authentication", "Missing or invalid data token");
  const method = event.req.method;
  if (method === "GET") {
    const key = event.url.searchParams.get("key");
    if (key) return json({ item: (await getArtifactData(claims.userId, id, key)) ?? null }, 200, CORS);
    const prefix = event.url.searchParams.get("prefix") ?? "";
    return json({ items: await listArtifactData(claims.userId, id, prefix) }, 200, CORS);
  }
  if (method === "POST") {
    if (!claims.canWrite) throw new ApiError("permission", "This page may not write its data");
    if (Number(event.req.headers.get("content-length") ?? 0) > MAX_BODY) throw new ApiError("invalid_request", "Request is too large");
    const text = await event.req.text();
    if (text.length > MAX_BODY) throw new ApiError("invalid_request", "Request is too large");
    let body: { op?: unknown; key?: unknown; value?: unknown };
    try {
      body = JSON.parse(text || "{}") as typeof body;
    } catch {
      throw new ApiError("invalid_request", "Body must be valid JSON");
    }
    const key = typeof body.key === "string" ? body.key : "";
    if (body.op === "set") await setArtifactData(claims.userId, id, key, body.value);
    else if (body.op === "delete") await deleteArtifactData(claims.userId, id, key);
    else throw new ApiError("invalid_request", "Unknown operation");
    return json({ ok: true }, 200, CORS);
  }
  throw new ApiError("invalid_request", "Method not allowed", { status: 405 });
}

export default defineHandler(async (event) => {
  try {
    return await handle(event);
  } catch (err) {
    const e = asApiError(err);
    return json(e.toJSON(), e.status, CORS);
  }
});
