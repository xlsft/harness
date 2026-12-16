import { and, eq, gt, like, lt } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { config } from "../env.ts";
import { ApiError } from "../lib/errors.ts";
import { newToken, sha256 } from "../lib/ids.ts";
import { artifactPage } from "./artifacts.ts";
import { authenticateAccessHash, type Principal } from "./devices.ts";

const ARTIFACT_LAUNCH_MS = 60_000;
const ARTIFACT_VIEW_MS = 3_600_000;
const grants = schema.verification;

/** @returns The canonical server URL for an artifact ID, without credentials. */
export function resolveArtifactLink(id: string): string {
  return `${config().publicUrl}/api/artifacts/${encodeURIComponent(id)}/view`;
}

async function issue(id: string, purpose: "launch" | "view", digest: string, ttl: number) {
  const key = newToken("av");
  const now = new Date();
  await getDb().insert(grants).values({
    id: sha256(key), identifier: `artifact:${purpose}:${id}`, value: digest,
    createdAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + ttl),
  });
  return key;
}

/**
 * @param p Authenticated client user.
 * @param id Artifact to open in the client's isolated browser.
 * @param bearer Verified caller token. Only its digest stays on the server.
 * @returns A one-use navigation that cannot authorize another artifact.
 */
export async function createArtifactLaunch(p: Principal, id: string, bearer: string): Promise<string> {
  await artifactPage(p, id);
  await getDb().delete(grants).where(and(like(grants.identifier, "artifact:%"), lt(grants.expiresAt, new Date())));
  const code = await issue(id, "launch", sha256(bearer), ARTIFACT_LAUNCH_MS);
  return `${resolveArtifactLink(id)}?launch=${code}`;
}

/**
 * @param id Artifact being opened.
 * @param code One-use code from the client.
 * @returns A browser grant, restricted to the original device and artifact.
 */
export async function exchangeArtifactLaunch(id: string, code: string) {
  await ensureDb();
  const [grant] = await getDb().delete(grants).where(and(
    eq(grants.id, sha256(code)), eq(grants.identifier, `artifact:launch:${id}`), gt(grants.expiresAt, new Date()),
  )).returning();
  if (!grant || !await authenticateAccessHash(grant.value)) throw new ApiError("permission", "Reopen this artifact from the catalog");
  return issue(id, "view", grant.value, ARTIFACT_VIEW_MS);
}

/**
 * @param id Artifact requested by the browser.
 * @param key Opaque cookie scoped to its routes.
 * @returns The viewer only while the original device grant is still valid.
 */
export async function resolveArtifactViewer(id: string, key: string) {
  await ensureDb();
  const [grant] = await getDb().select({ digest: grants.value }).from(grants).where(and(
    eq(grants.id, sha256(key)), eq(grants.identifier, `artifact:view:${id}`), gt(grants.expiresAt, new Date()),
  ));
  if (!grant) return undefined;
  return authenticateAccessHash(grant.digest);
}
