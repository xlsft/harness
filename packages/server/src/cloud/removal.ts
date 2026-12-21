import { and, eq } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import type { RemoveHostRequest } from "../gen/harness/cloud/v1/cloud_pb.ts";
import { ApiError } from "../lib/errors.ts";
import { newId, sha256 } from "../lib/ids.ts";
import { uninstall } from "./bootstrap.ts";
import { openRegistration } from "./host.ts";
import { reservations } from "./planLock.ts";
import { canInstall } from "./registration.ts";
import { connectPinned, verifyLocalServer } from "./ssh.ts";

const { cloudRegistration: registrations, cloudHost: hosts, cloudOperation: operations, cloudInstance: instances } = schema;

async function runRemoval(actorId: string, id: string, request: RemoveHostRequest, ca?: string) {
  const db = getDb();
  const { hostId } = request;
  let failure = "ssh_failed";
  try {
    const { client } = await connectPinned(actorId, request);
    try {
      if (hostId === "local") {
        failure = "wrong_server";
        await verifyLocalServer(client);
      }
      failure = "remove_failed";
      await uninstall(client, ca);
    } finally {
      client.end();
    }
    await db.transaction(async tx => {
      await tx.select().from(hosts).where(eq(hosts.id, hostId)).for("update");
      const [active] = await tx.update(operations).set({ state: "succeeded" })
        .where(and(eq(operations.id, id), eq(operations.state, "running"))).returning({ id: operations.id });
      if (!active) return;
      await tx.delete(registrations).where(eq(registrations.hostId, hostId));
      if (hostId === "local") {
        await tx.update(hosts).set({
          revision: newId("rev"), online: false, enabled: true,
          vcpu: 0, ramGib: 0, diskGib: 0, hardwareVcpu: 0, hardwareRamGib: 0, hardwareDiskGib: 0,
        }).where(eq(hosts.id, hostId));
      } else {
        await tx.delete(hosts).where(eq(hosts.id, hostId));
      }
    });
  } catch {
    // Keep the registration for retries and never persist SSH diagnostics.
    await db.update(operations).set({ state: "failed", failure })
      .where(and(eq(operations.id, id), eq(operations.state, "running")));
  }
}

/**
 * Reserve an empty host against placements before starting a pinned SSH uninstall.
 * @param actorId Authenticated host manager.
 * @param request Revision, typed confirmation and transient SSH credentials.
 * @returns The durable operation ID, including on replay.
 */
export async function removeHost(actorId: string, request: RemoveHostRequest) {
  const { requestId, hostId, revision, confirmedName, confirmedFingerprintSha256, inspectionId, username } = request;
  if (!requestId.trim() || requestId.length > 256 || username !== "root" || !confirmedName || !confirmedFingerprintSha256) {
    throw new ApiError("invalid_request", "Confirm the host name and SSH key");
  }
  const fingerprint = sha256(JSON.stringify({ kind: "remove", hostId, revision, confirmedName, confirmedFingerprintSha256, inspectionId }));
  await ensureDb();
  const result = await getDb().transaction(async tx => {
    const fleet = await tx.select().from(hosts).orderBy(hosts.id).for("update");
    const [retry] = await tx.select().from(operations).where(and(eq(operations.actorId, actorId), eq(operations.requestId, requestId)));
    if (retry) {
      if (retry.fingerprint !== fingerprint) throw new ApiError("conflict", "Request ID already used");
      return { operationId: retry.id, replay: true };
    }
    const host = fleet.find(row => row.id === hostId);
    const [row] = await tx.select().from(registrations).where(eq(registrations.hostId, hostId));
    if (!host || host.revision !== revision || host.name !== confirmedName || canInstall(host, row?.address ?? null)) {
      throw new ApiError("conflict", "Host changed or confirmation does not match");
    }
    const keys = row && openRegistration(row);
    if (keys ? keys.fingerprint !== confirmedFingerprintSha256 : hostId !== "local") {
      throw new ApiError("failed_precondition", "SSH key does not match this host");
    }
    const { participants, allocated } = await reservations(tx, await tx.select().from(instances));
    if (participants.has(hostId) || allocated.some(item => item.hostId === hostId)) {
      throw new ApiError("conflict", "Host still has machines or operations");
    }
    const operationId = newId("op");
    await tx.insert(operations).values({
      id: operationId, actorId, requestId, fingerprint, kind: "remove", hostId, state: "running", instanceId: "", failure: "",
    });
    return { operationId, ca: keys?.ca, replay: false };
  });
  if (!result.replay) {
    void runRemoval(actorId, result.operationId, request, result.ca).catch(() => {
      console.error("Could not persist Hypervisor removal result", result.operationId);
    });
  }
  return { operationId: result.operationId };
}
