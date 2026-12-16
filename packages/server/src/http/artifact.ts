import { config } from "../env.ts";
import { newToken, sha256 } from "../lib/ids.ts";
import { getCookie, type H3Event } from "h3";
import { resolveArtifactViewer } from "../services/artifact-access.ts";
import { getPrincipal } from "./util.ts";

/**
 * @param event Request for the viewer or its sandboxed content.
 * @param id Artifact whose browser grant can be used.
 * @returns An explicit sign-in takes precedence over an earlier page launch.
 */
export async function artifactPrincipal(event: H3Event, id: string) {
  const p = await getPrincipal(event);
  if (p || event.req.headers.has("authorization")) return p ?? null;
  const key = getCookie(event, "harness-artifact");
  if (!key) return null;
  return (await resolveArtifactViewer(id, key)) ?? null;
}

/** Resolve an opaque browser identity. Only the host receives the durable cookie. */
export function artifactBrowser(event: H3Event, id: string) {
  const cookie = getCookie(event, "harness-browser");
  const key = cookie && /^ab_[a-zA-Z0-9_-]{43}$/.test(cookie) ? cookie : newToken("ab");
  return {
    subject: sha256(id + ":" + key),
    attach(response: Response) {
      if (key !== cookie) response.headers.append("set-cookie", `harness-browser=${key}; Path=/; HttpOnly; Max-Age=31536000; SameSite=Lax${config().publicUrl.startsWith("https:") ? "; Secure" : ""}`);
      return response;
    },
  };
}
