import { config } from "../../env.ts";
import { ApiError } from "../../lib/errors.ts";
import { exchangeArtifactLaunch, resolveArtifactLink } from "../../services/artifact-access.ts";
import { artifactPage, deleteArtifact, updateArtifact } from "../../services/artifacts.ts";
import { artifactBrowser, artifactPrincipal } from "../artifact.ts";
import { renderArtifactDenied } from "../artifact-denied.ts";
import { renderArtifact } from "../artifact-page.ts";
import { api, param, readJson } from "../util.ts";

export default api(async (event) => {
  const id = param(event, "id");
  const method = event.req.method;
  const origin = new URL(config().publicUrl);
  const launch = event.url.searchParams.get("launch");
  if (method === "GET" || method === "HEAD") {
    try {
      if (method === "GET" && launch) {
        const key = await exchangeArtifactLaunch(id, launch);
        const link = resolveArtifactLink(id);
        const path = new URL(link).pathname;
        return new Response(null, { status: 303, headers: {
          location: link,
          "cache-control": "no-store",
          "referrer-policy": "no-referrer",
          "set-cookie": `harness-artifact=${key}; Path=${path}; HttpOnly; SameSite=Lax${origin.protocol === "https:" ? "; Secure" : ""}`,
        } });
      }
      const p = await artifactPrincipal(event, id);
      const page = await artifactPage(p, id);
      const content = event.url.pathname.endsWith("/view") ? "content" : encodeURIComponent(id) + "/content";
      const response = renderArtifact(page, method, content);
      return page.row.visibility === "public" ? artifactBrowser(event, id).attach(response) : response;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 403 || event.req.headers.get("accept")?.includes("application/json")) throw error;
      return renderArtifactDenied(method, !!launch);
    }
  }
  const p = await artifactPrincipal(event, id);
  if (method !== "PATCH" && method !== "DELETE") throw new ApiError("invalid_request", "Method not allowed", { status: 405 });
  if (!p || event.req.headers.get("origin") !== origin.origin) throw new ApiError("permission", "Sign in on this server to change access");
  if (method === "DELETE") {
    await deleteArtifact(p, id);
    return {};
  }
  const patch = await readJson(event);
  if (!patch || typeof patch !== "object") throw new ApiError("invalid_request", "Invalid artifact change");
  const { title, visibility, indexable } = patch;
  if (title !== undefined && typeof title !== "string") throw new ApiError("invalid_request", "Invalid title");
  if (visibility !== undefined && visibility !== "private" && visibility !== "shared" && visibility !== "public") throw new ApiError("invalid_request", "Invalid access");
  if (indexable !== undefined && typeof indexable !== "boolean") throw new ApiError("invalid_request", "Invalid indexing setting");
  if (title === undefined && visibility === undefined && indexable === undefined) throw new ApiError("invalid_request", "Missing artifact change");
  const { row } = await updateArtifact(p, id, { title, visibility, indexable });
  return { title: row.title, visibility: row.visibility, indexable: row.indexable };
});
