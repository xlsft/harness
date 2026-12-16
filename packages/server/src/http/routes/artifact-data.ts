/**
 * The small database of a published page (window.harness.db).
 *
 *   GET  /api/artifacts/:id/data?token=…&key=K        one item (null when missing)
 *   GET  /api/artifacts/:id/data?token=…&prefix=P     the items under a prefix
 *   POST /api/artifacts/:id/data?token=…              {op:"set"|"delete", key, value}
 *
 * Sandboxed pages omit cookies and send a signed scope in the authorization header.
 * Older callers may supply the same credential as a query parameter.
 */
import { defineHandler, type H3Event } from "h3";
import { readDataToken } from "../../lib/artifact-token.ts";
import { ApiError, asApiError } from "../../lib/errors.ts";
import { accessArtifactData } from "../../services/artifact-data.ts";
import { json, param } from "../util.ts";

const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, authorization",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

// A value is at most 256 KiB; leave room for the JSON around it.
const MAX_BODY = (256 << 10) + 4096;

async function handle(event: H3Event) {
  if (event.req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const id = param(event, "id");
  const claims = readDataToken(event.req.headers.get("authorization")?.replace(/^Bearer /i, "") ?? event.url.searchParams.get("token") ?? "");
  if (!claims || claims.artifactId !== id) throw new ApiError("authentication", "Missing or invalid data token");
  const method = event.req.method;
  if (method === "GET") {
    const key = event.url.searchParams.get("key");
    const prefix = event.url.searchParams.get("prefix") ?? "";
    return json(await accessArtifactData(claims, key === null ? { op: "list", prefix } : { op: "get", key }), 200, CORS);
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
    if (!body || typeof body.key !== "string" || (body.op !== "set" && body.op !== "delete")) throw new ApiError("invalid_request", "Invalid operation");
    return json(await accessArtifactData(claims, { op: body.op, key: body.key, value: body.value }), 200, CORS);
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
