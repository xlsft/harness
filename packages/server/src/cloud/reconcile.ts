import { Code, ConnectError } from "@connectrpc/connect";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { assertHostSupport, clientForHost } from "./host.ts";
import { recoverRegistrations } from "./registration.ts";
import { reconcileTransfers } from "./transfers.ts";
import { refreshFleet } from "./inventory.ts";

const { cloudInstance: instances, cloudOperation: operations } = schema;
const RECONCILE_INTERVAL_MS = 30_000;
const PROVISION_TIMEOUT_MS = 45 * 60_000;
let work: Promise<void> | undefined;
let requested = false;
let rescan = false;
let controller = new AbortController();

async function apply(row: typeof instances.$inferSelect, signal: AbortSignal, additions: string[]) {
  const client = await clientForHost(row.hostId);
  const instanceId = row.id;
  const options = { signal, timeoutMs: PROVISION_TIMEOUT_MS };
  if (row.state === "deleting") {
    await client.delete({ instanceId }, options);
    return;
  }
  const target = { instanceId, imageId: row.imageId, allowInternet: row.allowInternet, vcpu: row.vcpu, ramGib: row.ramGib, diskGib: row.diskGib };
  if (row.state === "reinstalling") {
    await assertHostSupport(client, row, signal);
    await client.reinstall({ operationId: row.operationId, target: { ...target, softwareIds: row.softwareIds } }, options);
    return;
  }
  if (row.state !== "provisioning" && !additions.length) {
    const current = await client.status({ instanceId }, options);
    if (current.running && (current.allowInternet ?? true) === row.allowInternet &&
        current.vcpu === row.vcpu && current.ramGib === row.ramGib && current.diskGib === row.diskGib) return;
  }
  await assertHostSupport(client, row, signal);
  await client.ensure({ ...target, softwareIds: additions }, options);
}

async function syncInstance(row: typeof instances.$inferSelect, signal: AbortSignal) {
  const db = getDb();
  const pending = ["provisioning", "updating", "deleting", "reinstalling"].includes(row.state);
  const current = and(eq(instances.id, row.id), eq(instances.operationId, row.operationId), eq(instances.state, row.state));
  let edit: typeof operations.$inferSelect.pendingEdit = null;
  if (pending) {
    const claimed = await db.update(operations).set({ state: "running" })
      .where(and(eq(operations.id, row.operationId), inArray(operations.state, ["pending", "running"]))).returning({ pendingEdit: operations.pendingEdit });
    if (!claimed[0]) return;
    edit = claimed[0].pendingEdit;
  }
  let failure = "";
  const additions = edit?.target.softwareIds?.filter(id => !row.softwareIds.includes(id)) ?? [];
  try {
    await apply(edit ? { ...row, ...edit.target } : row, signal, additions);
  } catch (error) {
    if (signal.aborted) return;
    const code = ConnectError.from(error).code;
    if (!pending || [Code.Unavailable, Code.DeadlineExceeded, Code.Canceled].includes(code)) {
      if (!pending) await db.update(instances).set({ state: "unavailable" }).where(current);
      return;
    }
    if (row.state === "reinstalling") failure = "reinstall_failed";
    else if (row.state === "updating" && code === Code.FailedPrecondition) failure = "live_limits_rejected";
    else if (additions.length) failure = "install_failed";
    else failure = "host_operation_failed";
  }
  if (!pending && row.state === "running") return;
  let update: Partial<typeof instances.$inferSelect> = { ...edit?.target, state: "running" };
  if (failure) update = edit && (failure === "live_limits_rejected" || failure === "reinstall_failed") ? edit.previous : { state: "failed" };
  await db.transaction(async tx => {
    // Admission checks both active and staged names under the same host lock.
    if (edit) await tx.select({ id: schema.cloudHost.id }).from(schema.cloudHost).where(eq(schema.cloudHost.id, row.hostId)).for("update");
    const changed = row.state === "deleting" && !failure
      ? await tx.delete(instances).where(current).returning({ id: instances.id })
      : await tx.update(instances).set(update).where(current).returning({ id: instances.id });
    if (!pending || !changed.length) return;
    await tx.update(operations).set({ state: failure ? "failed" : "succeeded", failure, pendingEdit: null })
      .where(eq(operations.id, row.operationId));
  });
}

async function drain(signal: AbortSignal) {
  while (requested && !signal.aborted) {
    requested = false;
    const full = rescan;
    rescan = false;
    if (full) await refreshFleet();
    await reconcileTransfers(signal);
    const states = ["provisioning", "updating", "deleting", "reinstalling"];
    if (full) states.push("running", "unavailable");
    const rows = await getDb().select().from(instances).where(inArray(instances.state, states));
    for (const row of rows) {
      if (signal.aborted) return;
      await syncInstance(row, signal);
    }
  }
}

/** Coalesces admissions and recovery passes. A disconnected UI cannot cancel durable work. */
export function reconcile(full = false) {
  if (controller.signal.aborted) return;
  requested = true;
  rescan ||= full;
  work ??= drain(controller.signal).catch(() => {
    console.error("[harness] cloud reconciliation interrupted, retrying on the next pass");
  }).finally(() => {
    work = undefined;
    if (requested) reconcile();
  });
  return work;
}

/** Starts recovery at boot and returns a shutdown hook that drains database activity. */
export function startCloud() {
  controller = new AbortController();
  void recoverRegistrations().catch(() => console.error("[harness] cloud registration recovery failed"));
  reconcile(true);
  const timer = setInterval(() => reconcile(true), RECONCILE_INTERVAL_MS);
  timer.unref();
  return async () => {
    clearInterval(timer);
    controller.abort();
    await work;
  };
}
