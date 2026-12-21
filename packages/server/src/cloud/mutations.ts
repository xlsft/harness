import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { getDb, schema, type Db } from "../db/index.ts";
import { ApiError } from "../lib/errors.ts";
import { newId, sha256 } from "../lib/ids.ts";
import type { CreateInstanceRequest, DeleteInstanceRequest, UpdateHostRequest, UpdateInstanceRequest, GetInstanceLimitsRequest, InstanceAccess } from "../gen/harness/cloud/v1/cloud_pb.ts";
import { reservations } from "./planLock.ts";
import { refreshFleet } from "./inventory.ts";
import { bestFit, getLimits } from "./placement.ts";
import { resolveSoftware } from "./software.ts";
import { reconcile } from "./reconcile.ts";

const { cloudHost: hosts, cloudInstance: instances, cloudOperation: operations } = schema;
type Mutation = { kind: "create"; request: CreateInstanceRequest }
  | { kind: "update"; request: UpdateInstanceRequest }
  | { kind: "delete"; request: DeleteInstanceRequest }
  | { kind: "host"; request: UpdateHostRequest };

/** Validates an instance name against committed and staged names. */
export function resolveName(input: string, rows: Pick<typeof instances.$inferSelect, "id" | "name">[], except?: string) {
  const name = input.trim();
  if (!name || name.length > 128 || /\p{Cc}/u.test(name)) throw new ApiError("invalid_request", "Invalid instance name");
  if (rows.some(i => i.id !== except && i.name.toLowerCase() === name.toLowerCase())) throw new ApiError("conflict", "Instance name already in use");
  return name;
}

/** Validates and deduplicates user and group identifiers under admission. */
export async function assignments(db: Db, access?: InstanceAccess) {
  const userIds = [...new Set(access?.userIds)];
  const groupIds = [...new Set(access?.groupIds)];
  const u = schema.user;
  const g = schema.directoryGroup;
  if (userIds.length && (await db.select({ id: u.id }).from(u).where(and(inArray(u.id, userIds), sql`${u.banned} is not true`))).length !== userIds.length) {
    throw new ApiError("invalid_request", "Unknown or disabled user");
  }
  if (groupIds.length && (await db.select({ id: g.id }).from(g).where(inArray(g.id, groupIds))).length !== groupIds.length) {
    throw new ApiError("invalid_request", "Unknown group");
  }
  return { userIds, groupIds };
}

/** @returns Capacity after crediting the edited instance on its current host. */
export async function limitsFor({ instanceId, requested }: GetInstanceLimitsRequest) {
  await refreshFleet();
  const db = getDb();
  const fleet = await db.select().from(hosts);
  const rows = await db.select().from(instances);
  const editing = rows.find(item => item.id === instanceId);
  if (instanceId !== undefined && !editing) throw new ApiError("not_found", "Instance not found");
  const capacity = await reservations(db, rows);
  return getLimits(fleet.filter(h => !capacity.draining.has(h.id)), capacity.allocated, requested, editing);
}

/** Atomically admits a mutation and its resource reservation, then wakes the worker.
 * @param actorId Authenticated operator.
 * @param input Authorized operation with explicit protobuf presence.
 * @returns The existing or newly admitted operation and associated instance.
 */
export async function submit(actorId: string, input: Mutation) {
  const { requestId } = input.request;
  if (!requestId.trim() || requestId.length > 256) throw new ApiError("invalid_request", "A request ID is required");
  const fingerprint = sha256(JSON.stringify(input));
  const reports = await refreshFleet();
  const result = await getDb().transaction(async tx => {
    // Every admission locks the same rows in order, including when the inventory is empty of guests.
    const fleet = await tx.select().from(hosts).orderBy(hosts.id).for("update");
    const [retry] = await tx.select().from(operations).where(and(eq(operations.actorId, actorId), eq(operations.requestId, requestId)));
    if (retry) {
      if (retry.fingerprint !== fingerprint) throw new ApiError("conflict", "Request ID already used with another payload");
      return { operationId: retry.id, instanceId: retry.instanceId };
    }
    const rows = await tx.select().from(instances);
    const capacity = await reservations(tx, rows);
    const pending = await tx.select({ id: operations.instanceId, name: sql<string>`${operations.pendingEdit}->'target'->>'name'` })
      .from(operations).where(isNotNull(operations.pendingEdit));
    let pendingEdit: typeof operations.$inferSelect.pendingEdit = null;
    const id = newId("op");
    const revision = newId("rev");
    let hostId = "local";
    let instanceId = "";
    if (input.kind === "host") {
      const r = input.request;
      const host = fleet.find(h => h.id === r.hostId);
      if (!host) throw new ApiError("not_found", "Host not found");
      if (capacity.participants.has(host.id)) throw new ApiError("conflict", "Host transfer in progress");
      if (host.revision !== r.revision) throw new ApiError("conflict", "Host has changed");
      const name = r.name?.trim() ?? host.name;
      if (r.name !== undefined) {
        if (!name || name.length > 128 || /\p{Cc}/u.test(name)) throw new ApiError("invalid_request", "Invalid host name");
        if (fleet.some(h => h.id !== host.id && h.name.toLowerCase() === name.toLowerCase())) {
          throw new ApiError("conflict", "Host name already in use");
        }
      }
      const { vcpu, ramGib, diskGib } = r.limits ?? host;
      if ((r.limits || r.enable || r.name === undefined) && (vcpu < 1 || ramGib < 1 || diskGib < 1 || vcpu > host.hardwareVcpu || ramGib > host.hardwareRamGib || diskGib > host.hardwareDiskGib)) {
        throw new ApiError("invalid_request", "Limits exceed host capacity");
      }
      hostId = host.id;
      await tx.update(hosts).set({ revision, name, customName: host.customName || name !== host.name,
        vcpu, ramGib, diskGib, enabled: r.enable || host.enabled }).where(eq(hosts.id, host.id));
    } else if (input.kind === "create") {
      const r = input.request;
      const name = resolveName(r.name, [...rows, ...pending]);
      if (!r.limits || !r.limits.vcpu || !r.limits.ramGib || !r.limits.diskGib) throw new ApiError("invalid_request", "Positive resource limits required");
      const softwareIds = resolveSoftware(r.imageId, [], r.softwareIds);
      const compatible = fleet.filter(h => reports.get(h.id)?.imageIds.includes(r.imageId));
      if (!compatible.length) throw new ApiError("invalid_request", "Unavailable image");
      const allowInternet = r.allowInternet ?? true;
      const eligible = compatible.filter(h => (allowInternet || reports.get(h.id)?.supportsInternetPolicy)
        && (!softwareIds.includes("podman") || reports.get(h.id)?.supportsPodman));
      if (!eligible.length) throw new ApiError("failed_precondition", "No compatible host supports the requested features");
      const host = bestFit(eligible.filter(h => !capacity.draining.has(h.id)), capacity.allocated, r.limits);
      if (!host) throw new ApiError("quota_exceeded", "No host has enough capacity");
      hostId = host.id;
      instanceId = newId("ins").toLowerCase();
      const { vcpu, ramGib, diskGib } = r.limits;
      const access = await assignments(tx, r.access);
      if (softwareIds.length) pendingEdit = {
        previous: { state: "failed", vcpu, ramGib, diskGib },
        target: { name, vcpu, ramGib, diskGib, softwareIds, allowInternet, ...access },
      };
      await tx.insert(instances).values({
        id: instanceId, hostId, name, revision, imageId: r.imageId, operationId: id, state: "provisioning",
        vcpu, ramGib, diskGib, softwareIds: [], allowInternet, ...access,
      });
    } else {
      const current = rows.find(i => i.id === input.request.instanceId);
      if (!current) throw new ApiError("not_found", "Instance not found");
      if (current.revision !== input.request.revision || !["running", "failed", "unavailable"].includes(current.state)) {
        throw new ApiError("conflict", "Instance changed or has an active operation");
      }
      instanceId = current.id;
      hostId = current.hostId;
      if (input.kind === "delete") {
        await tx.update(instances).set({ revision, operationId: id, state: "deleting" }).where(eq(instances.id, instanceId));
      } else {
        const changes = input.request.changes;
        if (!changes) throw new ApiError("invalid_request", "Expected supported changes");
        const name = resolveName(changes.name ?? current.name, [...rows, ...pending], current.id);
        if (changes.limits && !getLimits(fleet, capacity.allocated, changes.limits, current).fits) throw new ApiError("invalid_request", "Infeasible limits");
        const { vcpu, ramGib, diskGib } = changes.limits ?? current;
        const access = changes.access ? await assignments(tx, changes.access) : { userIds: current.userIds, groupIds: current.groupIds };
        const allowInternet = changes.allowInternet ?? current.allowInternet;
        if (!allowInternet && !reports.get(hostId)?.supportsInternetPolicy) {
          throw new ApiError("failed_precondition", "Host cannot disable internet access");
        }
        const softwareIds = resolveSoftware(current.imageId, current.softwareIds, changes.addSoftwareIds);
        if (softwareIds.includes("podman") && !reports.get(hostId)?.supportsPodman) {
          throw new ApiError("failed_precondition", "Host does not support Podman");
        }
        if ((!current.allowInternet || !allowInternet) && softwareIds.some(id => !current.softwareIds.includes(id))) {
          throw new ApiError("failed_precondition", "Enable internet access before installing additional software");
        }
        pendingEdit = {
          previous: { vcpu: current.vcpu, ramGib: current.ramGib, diskGib: current.diskGib, state: current.state },
          target: { name, vcpu, ramGib, diskGib, ...access, softwareIds, allowInternet },
        };
        await tx.update(instances).set({
          revision, operationId: id, state: "updating", diskGib,
          vcpu: Math.max(current.vcpu, vcpu), ramGib: Math.max(current.ramGib, ramGib),
        }).where(eq(instances.id, instanceId));
      }
    }
    await tx.insert(operations).values({ id, actorId, requestId, fingerprint, kind: input.kind, instanceId, hostId, pendingEdit,
      state: input.kind === "host" ? "succeeded" : "pending", failure: "" });
    return { operationId: id, instanceId };
  });
  reconcile();
  return result;
}
