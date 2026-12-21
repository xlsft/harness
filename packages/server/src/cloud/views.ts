import { asc, eq, sql } from "drizzle-orm";
import { can, type Capability } from "../auth/roles.ts";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { InstanceState, OperationState } from "../gen/harness/cloud/v1/cloud_pb.ts";
import { ApiError } from "../lib/errors.ts";
import { canInstall, preparedHost } from "./registration.ts";
import { reservations } from "./planLock.ts";
import { allocated } from "./placement.ts";

type Viewer = { id: string; role: string };

const INSTANCE_STATES = new Map<string, InstanceState>([
  ["provisioning", InstanceState.PROVISIONING],
  ["running", InstanceState.RUNNING],
  ["updating", InstanceState.UPDATING],
  ["reinstalling", InstanceState.REINSTALLING],
  ["moving", InstanceState.MOVING],
  ["deleting", InstanceState.DELETING],
  ["unavailable", InstanceState.UNAVAILABLE],
  ["failed", InstanceState.FAILED],
]);

const OPERATION_STATES = new Map<string, OperationState>([
  ["pending", OperationState.PENDING],
  ["running", OperationState.RUNNING],
  ["succeeded", OperationState.SUCCEEDED],
  ["failed", OperationState.FAILED],
]);

const OPERATION_FAILURES = new Map([
  ["transfer_unreachable", "The SSH transfer check failed. No instances were stopped."],
  ["transfer_failed", "The transfer failed. The original instances are running on the source host."],
  ["reinstall_failed", "System reinstall failed. Check the instance before retrying."],
  ["install_failed", "Software installation failed. Some packages may already be installed."],
  ["live_limits_rejected", "The host rejected the requested live resource limits"],
  ["remove_failed", "Hypervisor removal failed. Check the service and remaining data"],
  ["prepare_interrupted", "Host setup was interrupted. Inspect the host key again"],
  ["ssh_failed", "SSH verification or authentication failed"],
  ["wrong_server", "Cannot verify that SSH connects to this server"],
  ["host_registered", "Host already registered or being prepared"],
  ["bootstrap_failed", "Hypervisor installation failed"],
  ["host_unavailable", "Hypervisor is not ready or unreachable"],
]);

const OPERATION_PERMISSIONS = new Map<string, Capability>([
  ["create", "cloud.instances.create"],
  ["update", "cloud.instances.edit"],
  ["delete", "cloud.instances.delete"],
  ["reinstall", "cloud.instances.edit"],
  ["disable", "cloud.hosts.manage"],
  ["remove", "cloud.hosts.manage"],
  ["prepare", "cloud.hosts.manage"],
  ["add", "cloud.hosts.manage"],
  ["host", "cloud.hosts.manage"],
]);

/**
 * @param userId Authenticated principal.
 * @returns The instance-use predicate, independent of management privileges.
 */
export function assignedTo(userId: string) {
  const { cloudInstance: i, directoryGroupMember: m } = schema;
  return sql<boolean>`(jsonb_exists(${i.userIds}, ${userId}) OR EXISTS (
    SELECT 1 FROM ${m} WHERE ${m.userId} = ${userId} AND jsonb_exists(${i.groupIds}, ${m.groupId})
  ))`;
}

/**
 * @param user Authenticated viewer with the current role.
 * @returns Visible instances and capabilities based on live directory membership.
 */
export async function instancesFor(user: Viewer) {
  await ensureDb();
  const canEdit = can(user, "cloud.instances.edit");
  const canDelete = can(user, "cloud.instances.delete");
  const manage = canEdit || canDelete || can(user, "cloud.instances.create");
  const { cloudInstance: i, cloudHost: h } = schema;
  const assigned = assignedTo(user.id);
  const rows = await getDb().select({ instance: i, hostName: h.name, engineId: h.engineId, canUse: assigned })
    .from(i).leftJoin(h, eq(i.hostId, h.id)).where(manage ? undefined : assigned).orderBy(asc(i.name), asc(i.id));
  return {
    instances: rows.map(({ instance, hostName, engineId, canUse }) => ({
      id: instance.id,
      revision: instance.revision,
      name: instance.name,
      imageId: instance.imageId,
      allowInternet: instance.allowInternet,
      limits: { vcpu: instance.vcpu, ramGib: instance.ramGib, diskGib: instance.diskGib },
      installedSoftwareIds: instance.softwareIds,
      access: canEdit ? { userIds: instance.userIds, groupIds: instance.groupIds } : undefined,
      state: INSTANCE_STATES.get(instance.state) ?? InstanceState.UNAVAILABLE,
      hostId: instance.hostId,
      hostName: hostName ?? "",
      engineId: engineId ?? "",
      operationId: instance.operationId,
      canUse,
      canEdit,
      canDelete,
    })),
  };
}

/** @returns Host inventory and all reserved capacity for an authorized host manager. */
export async function hostsFor() {
  await ensureDb();
  return getDb().transaction(async (tx) => {
    const h = schema.cloudHost;
    const r = schema.cloudRegistration;
    const hosts = await tx.select({ host: h, address: r.address }).from(h).leftJoin(r, eq(r.hostId, h.id)).orderBy(asc(h.id));
    const { allocated: instances, participants } = await reservations(tx, await tx.select().from(schema.cloudInstance));
    return {
      hosts: hosts.map(({ host, address }) => {
        const used = allocated(host.id, instances);
        return {
          id: host.id,
          address: host.id === "local" ? "" : address ?? "",
          canInstall: canInstall(host, address),
          canRemove: !canInstall(host, address) && !participants.has(host.id) && !instances.some(row => row.hostId === host.id),
          name: host.name,
          revision: host.revision,
          thisServer: host.id === "local",
          enabled: host.enabled,
          online: host.online,
          engineId: host.engineId,
          hardware: { vcpu: host.hardwareVcpu, ramGib: host.hardwareRamGib, diskGib: host.hardwareDiskGib },
          limits: { vcpu: host.vcpu, ramGib: host.ramGib, diskGib: host.diskGib },
          allocated: used,
          overCapacity: used.vcpu > host.vcpu || used.ramGib > host.ramGib || used.diskGib > host.diskGib,
        };
      }),
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

/**
 * @param user Authenticated viewer with the current role.
 * @param operationId Opaque identifier issued on admission.
 * @returns Current operation state for the initiator or the corresponding manager.
 */
export async function operationFor(user: Viewer, operationId: string) {
  await ensureDb();
  const o = schema.cloudOperation;
  const [operation] = await getDb().select().from(o).where(eq(o.id, operationId));
  if (!operation) throw new ApiError("not_found", "Unknown cloud operation");
  const permission = OPERATION_PERMISSIONS.get(operation.kind);
  if (operation.actorId !== user.id && (!permission || !can(user, permission))) {
    throw new ApiError("permission", "Cannot view this cloud operation");
  }
  const state = OPERATION_STATES.get(operation.state) ?? OperationState.UNSPECIFIED;
  const message = OPERATION_FAILURES.get(operation.failure);
  const failure = message ? { code: operation.failure, message } : { code: "operation_failed", message: "Cloud operation failed" };
  return {
    operationId,
    state,
    preparedHost: operation.kind === "prepare" && state === OperationState.SUCCEEDED && operation.actorId === user.id
      ? await preparedHost(user.id, operationId) : undefined,
    failure: state === OperationState.FAILED ? failure : undefined,
  };
}
