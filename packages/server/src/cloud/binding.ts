import { and, eq } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { ApiError } from "../lib/errors.ts";
import { clientForHost, inspectSessionHost } from "./host.ts";
import { assignedTo } from "./views.ts";

const { cloudBinding: bindings, cloudInstance: instances, syncSession: sessions, user: users } = schema;
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function denied() {
  return new ApiError("permission", "No access to this cloud session");
}

async function checkOwner(userId: string, sessionId: string) {
  if (!sessionId.trim() || sessionId.length > 256 || /\p{Cc}/u.test(sessionId)) {
    throw new ApiError("invalid_request", "Invalid session ID");
  }
  await ensureDb();
  const [session] = await getDb().select({ userId: sessions.userId }).from(sessions).where(eq(sessions.id, sessionId));
  if (session && session.userId !== userId) throw denied();
}

/**
 * @param userId Verified principal.
 * @param instanceId Selected instance.
 * @returns The assigned instance and local login after live authorization.
 */
export async function instanceFor(userId: string, instanceId: string) {
  const [row] = await getDb().select({
    hostId: instances.hostId, name: instances.name, revision: instances.revision, state: instances.state,
    login: users.safeLinuxName,
  }).from(instances).innerJoin(users, eq(users.id, userId))
    .where(and(eq(instances.id, instanceId), assignedTo(userId)));
  if (!row) throw denied();
  const label = row.name.toLowerCase();
  return { ...row, instanceId, name: DNS_LABEL.test(label) ? label : instanceId.replaceAll("_", "-") };
}

async function lookup(userId: string, sessionId: string) {
  const [row] = await getDb().select().from(bindings).where(and(eq(bindings.userId, userId), eq(bindings.sessionId, sessionId)));
  return row?.instanceId;
}

/**
 * @param userId Authenticated session owner.
 * @param sessionId Local session identifier.
 * @param instanceId Requested instance with a direct or group assignment.
 * @param signal Caller cancellation.
 * @returns An immutable per-user binding after provisioning its guest account.
 */
export async function bindSession(userId: string, sessionId: string, instanceId: string, signal: AbortSignal) {
  await checkOwner(userId, sessionId);
  const previous = await lookup(userId, sessionId);
  if (previous && previous !== instanceId) throw new ApiError("conflict", "Session already bound");
  const instance = await instanceFor(userId, instanceId);
  if (instance.state !== "running") throw new ApiError("failed_precondition", "Instance is not running");
  const client = await clientForHost(instance.hostId);
  const report = await inspectSessionHost(client, signal);
  if (!report.supportsPreview) throw new ApiError("failed_precondition", "Update Hypervisor to support cloud sessions");
  try {
    await client.ensureUser({ instanceId, userId, login: instance.login }, { signal, timeoutMs: 15_000 });
  } catch {
    throw new ApiError("failed_precondition", "Cannot initialize the cloud account");
  }
  const current = await instanceFor(userId, instanceId);
  if (current.revision !== instance.revision || current.state !== "running") throw new ApiError("conflict", "Instance changed");
  await getDb().insert(bindings).values({ userId, sessionId, instanceId }).onConflictDoNothing();
  if (await lookup(userId, sessionId) !== instanceId) throw new ApiError("conflict", "Session already bound");
  return { instanceId, name: current.name };
}

/**
 * @param userId Authenticated user, never a caller-supplied principal.
 * @param sessionId Session visible to that user.
 * @returns The current DNS label and instance, or an empty response for an unbound session.
 */
export async function getSessionBinding(userId: string, sessionId: string) {
  await checkOwner(userId, sessionId);
  const instanceId = await lookup(userId, sessionId);
  if (!instanceId) return {};
  const { name } = await instanceFor(userId, instanceId);
  return { instanceId, name };
}

/**
 * @param userId Verified device owner.
 * @param sessionId User-scoped binding.
 * @param name Requested DNS label.
 * @returns Current placement after checking live membership and instance state.
 */
export async function previewTarget(userId: string, sessionId: string, name: string) {
  await checkOwner(userId, sessionId);
  const id = await lookup(userId, sessionId);
  if (!id) throw denied();
  const instance = await instanceFor(userId, id);
  if (instance.name !== name || instance.state !== "running") throw denied();
  return instance;
}
