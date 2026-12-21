import { setTimeout as delay } from "node:timers/promises";
import { and, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { ensureDb, getDb, schema, type Db } from "../db/index.ts";
import type { AddHostRequest, PrepareHostRequest } from "../gen/harness/cloud/v1/cloud_pb.ts";
import { deriveKey, encryptSecret } from "../lib/crypto.ts";
import { ApiError } from "../lib/errors.ts";
import { newId, sha256 } from "../lib/ids.ts";
import { bootstrap } from "./bootstrap.ts";
import { connectRemoteHost, openRegistration } from "./host.ts";
import { connectPinned, verifyLocalServer } from "./ssh.ts";

const { cloudRegistration: registrations, cloudOperation: operations, cloudHost: hosts } = schema;
const REGISTRATION_TTL_MS = 15 * 60_000;

function validateRequestId(id: string) {
  if (!id.trim() || id.length > 256) throw new ApiError("invalid_request", "A request ID is required");
}

async function previous(db: Db, actorId: string, requestId: string, fingerprint: string) {
  const [retry] = await db.select().from(operations).where(and(eq(operations.actorId, actorId), eq(operations.requestId, requestId)));
  if (retry && retry.fingerprint !== fingerprint) throw new ApiError("conflict", "Request ID already used with another payload");
  return retry;
}

/** A restart loses all in-flight SSH connections and their write-only passwords. */
export async function recoverRegistrations(): Promise<void> {
  await ensureDb();
  await getDb().transaction(async tx => {
    await tx.update(operations).set({ state: "failed", failure: "prepare_interrupted" })
      .where(and(inArray(operations.kind, ["prepare", "remove"]), inArray(operations.state, ["pending", "running"])));
    await tx.delete(registrations).where(and(isNull(registrations.hostId), eq(registrations.credentials, "")));
  });
}

async function inspect(credentials: Awaited<ReturnType<typeof bootstrap>>, engineId: string) {
  const report = await connectRemoteHost(credentials.origin, credentials).inspect({}, { timeoutMs: 10_000 });
  const diskGib = report.diskCapacityGib || report.diskFreeGib;
  if (report.engineId !== engineId || report.unavailableReasons.length || !report.vcpu || !report.ramGib || diskGib < 2) {
    throw new ApiError("failed_precondition", "The external host is not ready");
  }
  return { vcpu: report.vcpu, ramGib: report.ramGib, diskGib };
}

function defaults(hardware: Awaited<ReturnType<typeof inspect>>) {
  return { ...hardware, diskGib: Math.floor(hardware.diskGib * 0.9) };
}

/** @returns The initiating operator's unclaimed preparation without any transport secrets. */
export async function preparedHost(actorId: string, operationId: string) {
  const [row] = await getDb().select().from(registrations).where(and(
    eq(registrations.actorId, actorId), eq(registrations.operationId, operationId),
    isNull(registrations.hostId), gt(registrations.expiresAt, new Date()), ne(registrations.credentials, ""),
  ));
  if (!row) return;
  const { engineId, hardware } = openRegistration(row);
  if (!hardware) return;
  return {
    registrationId: row.id, address: row.address, expiresAt: row.expiresAt.toISOString(),
    engineId, hardware, defaultLimits: defaults(hardware),
  };
}

function seal(id: string, request: PrepareHostRequest, credentials: Awaited<ReturnType<typeof bootstrap>>, hardware?: Awaited<ReturnType<typeof inspect>>) {
  return encryptSecret(JSON.stringify({
    ...credentials, engineId: request.engineId, fingerprint: request.confirmedFingerprintSha256, hardware,
  }), id, deriveKey("cloud-host"));
}

/** @returns Whether this is a fresh built-in host without a previous installation. */
export function canInstall(host: typeof hosts.$inferSelect, address: string | null) {
  return host.id === "local" && !host.online && !host.hardwareVcpu && !address;
}

async function checkLocal(db: Db, revision: string) {
  const [host] = await db.select().from(hosts).where(eq(hosts.id, "local")).for("update");
  const [bound] = await db.select().from(registrations).where(eq(registrations.hostId, "local"));
  if (!host || host.revision !== revision || !canInstall(host, bound?.address ?? null)) {
    throw new ApiError("conflict", "Local host changed or already installed");
  }
}

async function reserve(id: string, actorId: string, operationId: string, address: string, request: PrepareHostRequest) {
  return getDb().transaction(async tx => {
    if (request.localRevision !== undefined) await checkLocal(tx, request.localRevision);
    const [prior] = await tx.select().from(registrations).where(eq(registrations.address, address)).for("update");
    let existing;
    if (prior) {
      const [active] = await tx.select({ id: operations.id }).from(operations)
        .where(and(eq(operations.id, prior.operationId), inArray(operations.state, ["pending", "running"])));
      if (active || prior.hostId || !prior.credentials || prior.expiresAt.getTime() > Date.now()) {
        throw new ApiError("conflict", "Host already registered");
      }
      // A fresh pinned login may resume an abandoned installation, never a different operator's.
      existing = openRegistration(prior);
      if (prior.actorId !== actorId || existing.fingerprint !== request.confirmedFingerprintSha256) {
        throw new ApiError("conflict", "Host identity changed");
      }
      await tx.delete(registrations).where(eq(registrations.id, prior.id));
    }
    // Never expose a valid token until the inspection and operation have committed together.
    await tx.insert(registrations).values({
      id, actorId, operationId, address, credentials: existing ? seal(id, request, existing) : "", expiresAt: new Date(0),
    });
    return existing;
  });
}

async function inspectAfterInstall(credentials: Awaited<ReturnType<typeof bootstrap>>, engineId: string) {
  // A systemd unit may be active slightly before its TLS listener accepts connections.
  for (let attempt = 0; ; attempt++) {
    try {
      return await inspect(credentials, engineId);
    } catch (error) {
      if (attempt >= 2) throw error;
      await delay(500);
    }
  }
}

async function runPreparation(actorId: string, operationId: string, request: PrepareHostRequest) {
  const db = getDb();
  const id = newId("registration", 24);
  let failure = "ssh_failed";
  try {
    const { client, address } = await connectPinned(actorId, request);
    const host = address.toLowerCase();
    let credentials;
    let hardware;
    try {
      if (request.localRevision !== undefined) {
        failure = "wrong_server";
        await verifyLocalServer(client);
      }
      failure = "host_registered";
      const existing = await reserve(id, actorId, operationId, host, request);
      if (existing) {
        try {
          hardware = await inspect(existing, request.engineId);
          credentials = existing;
        } catch {
          // A crash before installation leaves saved keys but no unit. Bootstrap verifies
          // there is no existing installation over the pinned connection before replacing keys.
          failure = "host_unavailable";
        }
      } else {
        failure = "bootstrap_failed";
      }
      credentials ??= await bootstrap(client, host, async keys => {
        const [saved] = await db.update(registrations).set({ credentials: seal(id, request, keys) })
          .where(eq(registrations.id, id)).returning({ id: registrations.id });
        if (!saved) throw new ApiError("conflict", "Host preparation interrupted");
      });
    } finally {
      client.end();
    }
    failure = "host_unavailable";
    hardware ??= await inspectAfterInstall(credentials, request.engineId);
    const encrypted = seal(id, request, credentials, hardware);
    await db.transaction(async tx => {
      if (request.localRevision !== undefined) {
        await checkLocal(tx, request.localRevision);
        await tx.update(hosts).set({
          ...defaults(hardware), online: true, revision: newId("rev"),
          hardwareVcpu: hardware.vcpu, hardwareRamGib: hardware.ramGib, hardwareDiskGib: hardware.diskGib,
        }).where(eq(hosts.id, "local"));
      }
      const [active] = await tx.update(operations).set({ state: "succeeded" })
        .where(and(eq(operations.id, operationId), eq(operations.state, "running"))).returning({ id: operations.id });
      if (!active) throw new ApiError("conflict", "Preparation no longer active");
      await tx.update(registrations).set({
        hostId: request.localRevision === undefined ? null : "local", credentials: encrypted,
        expiresAt: new Date(Date.now() + REGISTRATION_TTL_MS),
      })
        .where(eq(registrations.id, id));
    });
  } catch {
    // SSH and installer errors can contain secrets. Persist only the failed phase.
    await db.transaction(async tx => {
      await tx.update(operations).set({ state: "failed", failure })
        .where(and(eq(operations.id, operationId), eq(operations.state, "running")));
      await tx.delete(registrations).where(and(eq(registrations.id, id), eq(registrations.credentials, "")));
    });
  }
}

/**
 * @param actorId Authenticated host manager.
 * @param request Verified SSH inspection and transient bootstrap credentials.
 * @returns A durable operation ID while setup proceeds outside the RPC.
 */
export async function prepareHost(actorId: string, request: PrepareHostRequest) {
  validateRequestId(request.requestId);
  if (request.username !== "root") throw new ApiError("invalid_request", "Hypervisor installation requires root");
  if (request.engineId !== "gvisor") throw new ApiError("invalid_request", "Unsupported engine");
  await ensureDb();
  const { requestId, inspectionId, confirmedFingerprintSha256, username, engineId, localRevision } = request;
  const fingerprint = sha256(JSON.stringify({ inspectionId, confirmedFingerprintSha256, username, engineId, localRevision }));
  const operationId = newId("op");
  const db = getDb();
  const [created] = await db.insert(operations).values({
    id: operationId, actorId, requestId, fingerprint, kind: "prepare", instanceId: "", hostId: localRevision === undefined ? "" : "local", state: "running", failure: "",
  }).onConflictDoNothing().returning({ id: operations.id });
  if (!created) {
    const retry = await previous(db, actorId, requestId, fingerprint);
    if (!retry) throw new ApiError("conflict", "Cannot admit host preparation");
    return { operationId: retry.id };
  }
  void runPreparation(actorId, operationId, request).catch(() => {
    // Recovery will fail the job on the next start if even recording the failure was unavailable.
    console.error("Could not persist cloud host preparation result", operationId);
  });
  return { operationId };
}

/**
 * @param actorId Manager who owns the setup operation.
 * @param request One-time registration and optional scheduling ceilings.
 * @returns The admitted host ID and the durable operation ID, including on replay.
 */
export async function addHost(actorId: string, request: AddHostRequest) {
  const { requestId, registrationId } = request;
  validateRequestId(requestId);
  const name = request.name.trim();
  if (!name || name.length > 128 || /\p{Cc}/u.test(name)) throw new ApiError("invalid_request", "Invalid host name");
  await ensureDb();
  const db = getDb();
  const fingerprint = sha256(JSON.stringify(request));
  const pending = and(eq(registrations.id, registrationId), eq(registrations.actorId, actorId), isNull(registrations.hostId));
  const [row] = await db.select().from(registrations).where(and(pending, gt(registrations.expiresAt, new Date())));
  const replay = await previous(db, actorId, requestId, fingerprint);
  if (replay) return { operationId: replay.id, hostId: replay.hostId };
  if (!row?.credentials) throw new ApiError("conflict", "Invalid or expired host registration");
  const credentials = openRegistration(row);
  const { engineId } = credentials;
  let hardware;
  try {
    hardware = await inspect(credentials, engineId);
  } catch {
    throw new ApiError("failed_precondition", "The external host is not ready");
  }
  const { vcpu, ramGib, diskGib } = request.limits ?? defaults(hardware);
  if (vcpu < 1 || ramGib < 1 || diskGib < 1 || vcpu > hardware.vcpu || ramGib > hardware.ramGib || diskGib > hardware.diskGib) {
    throw new ApiError("invalid_request", "Limits exceed host capacity");
  }
  return db.transaction(async tx => {
    const fleet = await tx.select().from(hosts).orderBy(hosts.id).for("update");
    const [active] = await tx.select({ id: registrations.id }).from(registrations).where(pending).for("update");
    const retry = await previous(tx, actorId, requestId, fingerprint);
    if (retry) return { operationId: retry.id, hostId: retry.hostId };
    if (!active || row.expiresAt.getTime() <= Date.now()) throw new ApiError("conflict", "Invalid or expired host registration");
    if (fleet.some(h => h.name.toLowerCase() === name.toLowerCase())) throw new ApiError("conflict", "Host name already in use");
    const hostId = newId("host");
    const operationId = newId("op");
    await tx.insert(hosts).values({
      id: hostId, revision: newId("rev"), name, engineId, enabled: request.enabled ?? true, online: true,
      vcpu, ramGib, diskGib, hardwareVcpu: hardware.vcpu, hardwareRamGib: hardware.ramGib, hardwareDiskGib: hardware.diskGib,
    });
    await tx.update(registrations).set({ hostId }).where(eq(registrations.id, registrationId));
    await tx.insert(operations).values({
      id: operationId, actorId, requestId, fingerprint, kind: "add", instanceId: "", hostId, state: "succeeded", failure: "",
    });
    return { operationId, hostId };
  });
}
