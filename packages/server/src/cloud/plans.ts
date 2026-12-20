import { fromJsonString, toJsonString } from "@bufbuild/protobuf";
import { and, eq, inArray, lt } from "drizzle-orm";
import { getDb, schema, type Db } from "../db/index.ts";
import {
  ConfirmPlanRequestSchema, PlanDisableHostRequestSchema, PlanReinstallRequestSchema,
  type ConfirmPlanRequest, type PlanDisableHostRequest, type PlanReinstallRequest,
} from "../gen/harness/cloud/v1/cloud_pb.ts";
import { ApiError } from "../lib/errors.ts";
import { newId, sha256 } from "../lib/ids.ts";
import { refreshFleet } from "./inventory.ts";
import { assignments, resolveName } from "./mutations.ts";
import { allocated, getLimits, planEvacuation } from "./placement.ts";
import { assertNoActivePlan } from "./planLock.ts";
import { reconcile } from "./reconcile.ts";
import { resolveSoftware } from "./software.ts";

const { cloudHost: hosts, cloudInstance: instances, cloudOperation: operations, cloudPlan: plans } = schema;
const PLAN_TTL_MS = 5 * 60_000;
type Host = typeof hosts.$inferSelect;

function stale() {
  return new ApiError("conflict", "Cloud plan expired or changed. Review a new plan.");
}

async function inventory(tx: Db, fleet: Host[]) {
  await assertNoActivePlan(tx);
  const rows = await tx.select().from(instances).orderBy(instances.id).for("update");
  return { fleet, rows };
}

type Reports = Awaited<ReturnType<typeof refreshFleet>>;
type Inventory = Awaited<ReturnType<typeof inventory>>;

function fingerprint(request: string, snapshot: Inventory, changes: unknown, relevant: string[]) {
  const fleet = snapshot.fleet.filter(h => relevant.includes(h.id)).map(h => [h.id, h.revision, h.engineId, h.online, h.enabled]);
  const rows = snapshot.rows.filter(i => relevant.includes(i.hostId)).map(i => [i.id, i.hostId, i.revision, i.state]);
  return sha256(JSON.stringify({ request, fleet, rows, changes }));
}

async function savePlan(tx: Db, actorId: string, kind: "reinstall" | "disable", request: string, fingerprint: string) {
  const id = newId("plan", 24);
  const expiresAt = new Date(Date.now() + PLAN_TTL_MS);
  await tx.delete(plans).where(lt(plans.expiresAt, new Date()));
  await tx.insert(plans).values({ id, actorId, kind, request, fingerprint, expiresAt });
  return { id, expiresAt: expiresAt.toISOString() };
}

async function reinstall(tx: Db, snapshot: Inventory, reports: Reports, req: PlanReinstallRequest) {
  const { fleet, rows } = snapshot;
  const item = rows.find(i => i.id === req.instanceId);
  if (!item) throw new ApiError("not_found", "Instance not found");
  if (item.revision !== req.revision || !["running", "failed", "unavailable"].includes(item.state)) throw stale();
  const host = fleet.find(h => h.id === item.hostId);
  if (!host?.online || !host.enabled || !reports.get(host.id)?.imageIds.includes(req.imageId) || item.imageId === req.imageId) {
    throw new ApiError("invalid_request", "Choose another available image");
  }
  const changes = req.changes;
  const { vcpu, ramGib, diskGib } = changes?.limits ?? item;
  if (!getLimits(fleet, rows, { vcpu, ramGib, diskGib }, item).fits || allocated(host.id, rows).diskGib + diskGib > host.diskGib) {
    throw new ApiError("quota_exceeded", "Insufficient capacity for the replacement disk and requested limits");
  }
  const pending = await tx.select({ id: operations.instanceId, edit: operations.pendingEdit }).from(operations)
    .where(inArray(operations.state, ["pending", "running"]));
  const names = pending.flatMap(p => p.edit ? [{ id: p.id, name: p.edit.target.name }] : []);
  const name = resolveName(changes?.name ?? item.name, [...rows, ...names], item.id);
  const access = changes?.access ? await assignments(tx, changes.access) : { userIds: item.userIds, groupIds: item.groupIds };
  const softwareIds = resolveSoftware(req.imageId, item.softwareIds, changes?.addSoftwareIds ?? []);
  if (softwareIds.includes("podman") && !reports.get(host.id)?.supportsPodman) {
    throw new ApiError("failed_precondition", "Host does not support Podman");
  }
  const allowInternet = changes?.allowInternet ?? item.allowInternet;
  if (!allowInternet && !reports.get(host.id)?.supportsInternetPolicy) {
    throw new ApiError("failed_precondition", "Host cannot disable internet access");
  }
  const target = { name, vcpu, ramGib, diskGib, imageId: req.imageId, softwareIds, allowInternet, ...access };
  const request = toJsonString(PlanReinstallRequestSchema, req);
  return { item, target, request, fingerprint: fingerprint(request, snapshot, target, [host.id]) };
}

function disable(snapshot: Inventory, reports: Reports, req: PlanDisableHostRequest) {
  const { fleet, rows } = snapshot;
  const host = fleet.find(h => h.id === req.hostId);
  if (!host) throw new ApiError("not_found", "Host not found");
  if (!host.enabled || host.revision !== req.revision) throw stale();
  const { vcpu, ramGib, diskGib } = req.limits ?? host;
  if (req.limits && (!vcpu || !ramGib || !diskGib || vcpu > host.hardwareVcpu || ramGib > host.hardwareRamGib || diskGib > host.hardwareDiskGib)) {
    throw new ApiError("invalid_request", "Limits exceed host capacity");
  }
  const capable = new Set(fleet.filter(h => reports.get(h.id)?.supportsInternetPolicy).map(h => h.id));
  const podman = new Set(fleet.filter(h => reports.get(h.id)?.supportsPodman).map(h => h.id));
  const result = planEvacuation(host, fleet, rows, capable, podman);
  const moves = result.moves.map(({ instance, destination }) => {
    const to = host.online && instance.state === "running" ? destination : undefined;
    return {
      instanceId: instance.id, instanceName: instance.name,
      limits: { vcpu: instance.vcpu, ramGib: instance.ramGib, diskGib: instance.diskGib },
      destinationHostId: to?.id, destinationHostName: to?.name ?? "",
    };
  });
  const ready = result.ready && moves.every(move => !!move.destinationHostId);
  const request = toJsonString(PlanDisableHostRequestSchema, req);
  const relevant = [host.id, ...moves.map(move => move.destinationHostId ?? "")];
  return { host, limits: { vcpu, ramGib, diskGib }, ready, moves, request, fingerprint: fingerprint(request, snapshot, moves, relevant) };
}

/**
 * @param actorId Authenticated editor.
 * @param req Requested replacement OS and edits.
 * @returns An expiring review without changing the instance.
 */
export async function planReinstall(actorId: string, req: PlanReinstallRequest) {
  const reports = await refreshFleet();
  return getDb().transaction(async tx => {
    const fleet = await tx.select().from(hosts).orderBy(hosts.id).for("update");
    const next = await reinstall(tx, await inventory(tx, fleet), reports, req);
    const plan = await savePlan(tx, actorId, "reinstall", next.request, next.fingerprint);
    return { plan, instanceName: next.item.name, currentImageId: next.item.imageId, targetImageId: req.imageId, softwareIds: next.target.softwareIds };
  });
}

/**
 * @param actorId Authorized host operator.
 * @param req Source host and optional new limits.
 * @returns A move for every affected instance, with a plan only for a complete placement.
 */
export async function planDisableHost(actorId: string, req: PlanDisableHostRequest) {
  const reports = await refreshFleet();
  return getDb().transaction(async tx => {
    const fleet = await tx.select().from(hosts).orderBy(hosts.id).for("update");
    const next = disable(await inventory(tx, fleet), reports, req);
    const plan = next.ready ? await savePlan(tx, actorId, "disable", next.request, next.fingerprint) : undefined;
    return { plan, moves: next.moves };
  });
}

/**
 * @param actorId Operator authorized for this type of confirmation.
 * @param req Reviewed plan ID and idempotency key.
 * @returns The operation admitted after revalidation or its previously issued ID.
 */
export async function confirmPlan(actorId: string, req: ConfirmPlanRequest) {
  const { requestId, confirmation } = req;
  if (!requestId.trim() || requestId.length > 256 || !confirmation.value) throw new ApiError("invalid_request", "Request and confirmation required");
  const kind = confirmation.case === "eraseAndReinstallPlanId" ? "reinstall" : "disable";
  const planId = confirmation.value;
  const fingerprint = sha256(toJsonString(ConfirmPlanRequestSchema, req));
  const reports = await refreshFleet();
  const result = await getDb().transaction(async tx => {
    const fleet = await tx.select().from(hosts).orderBy(hosts.id).for("update");
    const [retry] = await tx.select().from(operations).where(and(eq(operations.actorId, actorId), eq(operations.requestId, requestId)));
    if (retry) {
      if (retry.kind !== kind || retry.fingerprint !== fingerprint) throw stale();
      return { operationId: retry.id };
    }
    const [plan] = await tx.select().from(plans).where(and(eq(plans.id, planId), eq(plans.actorId, actorId), eq(plans.kind, kind))).for("update");
    if (!plan || plan.expiresAt.getTime() <= Date.now()) throw stale();
    const snapshot = await inventory(tx, fleet);
    const id = newId("op").toLowerCase();
    const op = { id, actorId, kind, state: "pending", requestId, fingerprint, failure: "" };
    if (kind === "reinstall") {
      let next;
      try {
        next = await reinstall(tx, snapshot, reports, fromJsonString(PlanReinstallRequestSchema, plan.request));
      } catch (error) {
        if (error instanceof ApiError) throw stale();
        throw error;
      }
      const { item, target } = next;
      if (next.fingerprint !== plan.fingerprint) throw stale();
      const previous = { state: item.state, vcpu: item.vcpu, ramGib: item.ramGib, diskGib: item.diskGib };
      await tx.update(instances).set({
        state: "reinstalling", operationId: id, revision: newId("rev"),
        vcpu: Math.max(target.vcpu, item.vcpu), ramGib: Math.max(target.ramGib, item.ramGib), diskGib: item.diskGib + target.diskGib,
      }).where(eq(instances.id, item.id));
      await tx.insert(operations).values({ ...op, instanceId: item.id, hostId: item.hostId, pendingEdit: { previous, target } });
    } else {
      let next;
      try {
        next = disable(snapshot, reports, fromJsonString(PlanDisableHostRequestSchema, plan.request));
      } catch (error) {
        if (error instanceof ApiError) throw stale();
        throw error;
      }
      if (!next.ready || next.fingerprint !== plan.fingerprint) throw stale();
      const moves = next.moves.map(move => ({ instanceId: move.instanceId, destinationHostId: move.destinationHostId! }));
      if (!moves.length) {
        await tx.update(hosts).set({ ...next.limits, enabled: false, revision: newId("rev") }).where(eq(hosts.id, next.host.id));
        op.state = "succeeded";
      }
      for (const move of moves) {
        await tx.update(instances).set({ state: "moving", operationId: id, revision: newId("rev") }).where(eq(instances.id, move.instanceId));
      }
      await tx.insert(operations).values({
        ...op, instanceId: "", hostId: next.host.id, transfer: { limits: next.limits, moves, phase: "copy" },
      });
    }
    await tx.delete(plans).where(eq(plans.id, plan.id));
    return { operationId: id };
  });
  reconcile();
  return result;
}
