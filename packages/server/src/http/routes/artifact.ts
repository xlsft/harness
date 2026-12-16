/**
 * GET and HEAD /api/artifacts/:id/content: the bytes of an artifact the caller may see, under the sandbox policy of
 * src/services/artifacts.ts. ?version=N picks a version, ?download=1 asks for an attachment, ?thumbnail=1 asks for the
 * catalog's screenshot. A public artifact answers without any sign-in.
 */
import { ApiError } from "../../lib/errors.ts";
import { serveArtifact } from "../../services/artifacts.ts";
import { artifactBrowser, artifactPrincipal } from "../artifact.ts";
import { api, param } from "../util.ts";

export default api(async (event) => {
  const method = event.req.method;
  if (method !== "GET" && method !== "HEAD") throw new ApiError("invalid_request", "Method not allowed", { status: 405 });
  const id = param(event, "id");
  const p = await artifactPrincipal(event, id);
  const q = event.url.searchParams;
  const version = Number.parseInt(q.get("version") ?? "0", 10);
  let browser: ReturnType<typeof artifactBrowser> | undefined;
  const response = await serveArtifact(p, id, {
    browser: () => (browser = artifactBrowser(event, id)).subject,
    version: Number.isSafeInteger(version) && version > 0 ? version : 0,
    download: q.get("download") === "1",
    thumbnail: q.get("thumbnail") === "1",
    method,
    ifNoneMatch: event.req.headers.get("if-none-match"),
  });
  return browser?.attach(response) ?? response;
});
