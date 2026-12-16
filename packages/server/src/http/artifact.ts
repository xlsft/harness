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
