import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { newId } from "../lib/ids.ts";
import { assertHostSupport, clientForHost, transferAddress } from "./host.ts";

const { cloudOperation: jobs, cloudInstance: guests, cloudHost: hosts } = schema;
type Job = typeof jobs.$inferSelect;
type Guest = typeof guests.$inferSelect;
const CONTROL_MS = 120_000;
const COPY_MS = 2 * 60 * 60_000;

function target(row: Guest) {
  return { instanceId: row.id, imageId: row.imageId, allowInternet: row.allowInternet, vcpu: row.vcpu, ramGib: row.ramGib, diskGib: row.diskGib };
}

async function resume(hostId: string, row: Guest, signal: AbortSignal) {
  const client = await clientForHost(hostId);
  const options = { signal, timeoutMs: CONTROL_MS };
  const instanceId = row.id;
  // Never create an empty replacement if the original volume has disappeared.
  const current = await client.status({ instanceId }, options);
  if (!current.running || (current.allowInternet ?? true) !== row.allowInternet) {
    await assertHostSupport(client, row, signal);
    await client.ensure(target(row), options);
  }
  const status = await client.status({ instanceId }, options);
  if (!status.running || status.diskGib !== row.diskGib || (status.allowInternet ?? true) !== row.allowInternet) {
    throw new Error("Transferred instance is not ready");
  }
}

async function probe(job: Job, row: Guest, destinationId: string, signal: AbortSignal) {
  const source = await clientForHost(job.hostId);
  const destination = await clientForHost(destinationId);
  const preferred = await transferAddress(destinationId);
  const instanceId = row.id;
  const operationId = newId("probe").toLowerCase();
  const { token, fingerprint, port, addresses } = await destination.receive({
    operationId, target: target(row), probeOnly: true,
  }, { signal, timeoutMs: CONTROL_MS });
  const candidates = new Set([preferred, ...addresses].filter(Boolean));
  for (const address of [...candidates].slice(0, 6)) {
    try {
      await source.send({ instanceId, address, port, fingerprint, token, probeOnly: true }, { signal, timeoutMs: 5000 });
      return address;
    } catch {
      if (signal.aborted) break;
    }
  }
  // A separate probe ID cannot match the receipt of a previous copy.
  await destination.delete({ instanceId, transferId: operationId }, { timeoutMs: 5000 }).catch(() => {
    // The receiving host also expires abandoned probe keys independently.
  });
  throw new Error("Cannot establish the direct host connection");
}

async function copy(job: Job, row: Guest, destinationHostId: string, address: string, signal: AbortSignal) {
  const options = { signal, timeoutMs: CONTROL_MS };
  const source = await clientForHost(job.hostId);
  const destination = await clientForHost(destinationHostId);
  const instanceId = row.id;
  const request = { operationId: job.id, target: target(row) };
  await assertHostSupport(destination, row, signal);
  await source.stop({ instanceId }, options);
  const receiver = await destination.receive(request, options);
  if (!receiver.complete) {
    const { port, fingerprint, token } = receiver;
    if (!port || !fingerprint || !token) throw new Error("Incomplete transfer ticket");
    await source.send({ instanceId, address, port, fingerprint, token }, { signal, timeoutMs: COPY_MS });
    if (!(await destination.receive(request, options)).complete) throw new Error("Unverified transfer");
  }
  await resume(destinationHostId, row, signal);
}

async function execute(job: Job, signal: AbortSignal) {
  const transfer = job.transfer;
  if (!transfer) throw new Error("Missing transfer plan");
  const db = getDb();
  const rows = await db.select().from(guests).where(eq(guests.operationId, job.id));
  const moves = transfer.moves.map(move => {
    const row = rows.find(item => item.id === move.instanceId);
    if (!row || row.state !== "moving") throw new Error("Transfer ownership changed");
    return { row, destination: move.destinationHostId };
  });
  const current = and(eq(jobs.id, job.id), eq(jobs.state, "running"));
  if (transfer.phase === "copy") {
    try {
      const routes = new Map<string, string>();
      for (const { row, destination } of moves) {
        if (!row.allowInternet || row.softwareIds.includes("podman")) await assertHostSupport(await clientForHost(destination), row, signal);
      }
      for (const move of moves) {
        if (!routes.has(move.destination)) routes.set(move.destination, await probe(job, move.row, move.destination, signal));
      }
      if (job.state === "pending") {
        const claimed = await db.update(jobs).set({ state: "running" })
          .where(and(eq(jobs.id, job.id), eq(jobs.state, "pending"))).returning({ id: jobs.id });
        if (!claimed.length) return;
        job.state = "running";
      }
      for (const move of moves) await copy(job, move.row, move.destination, routes.get(move.destination)!, signal);
    } catch {
      if (signal.aborted) return;
      if (job.state === "pending") {
        await db.transaction(async tx => {
          const failed = await tx.update(jobs).set({ state: "failed", failure: "transfer_unreachable" })
            .where(and(eq(jobs.id, job.id), eq(jobs.state, "pending"))).returning({ id: jobs.id });
          if (failed.length) await tx.update(guests).set({ state: "running", revision: newId("rev") }).where(eq(guests.operationId, job.id));
        });
        return;
      }
      transfer.phase = "rollback";
      await db.update(jobs).set({ transfer }).where(current);
    }
    if (transfer.phase === "copy") {
      // The durable switch is the point of no return. Retrying cleanup must never restore the old copy.
      await db.transaction(async tx => {
        await tx.select({ id: hosts.id }).from(hosts).orderBy(hosts.id).for("update");
        const changed = await tx.update(jobs).set({ transfer: { ...transfer, phase: "cleanup" } }).where(current).returning({ id: jobs.id });
        if (!changed.length) throw new Error("Transfer no longer active");
        for (const { row, destination } of moves) {
          await tx.update(guests).set({ hostId: destination, revision: newId("rev") }).where(eq(guests.id, row.id));
        }
        await tx.update(hosts).set({ ...transfer.limits, enabled: false, revision: newId("rev") }).where(eq(hosts.id, job.hostId));
      });
      transfer.phase = "cleanup";
    }
  }
  const rollback = transfer.phase === "rollback";
  for (const { row, destination } of moves) {
    const client = await clientForHost(rollback ? destination : job.hostId);
    await client.delete({ instanceId: row.id, transferId: rollback ? job.id : undefined }, { signal, timeoutMs: CONTROL_MS });
    if (rollback) await resume(job.hostId, row, signal);
  }
  await db.transaction(async tx => {
    await tx.update(guests).set({ state: "running", revision: newId("rev") }).where(eq(guests.operationId, job.id));
    await tx.update(jobs).set({ state: rollback ? "failed" : "succeeded", failure: rollback ? "transfer_failed" : "" }).where(current);
  });
}

/**
 * @param signal Shutdown signal. A fresh worker continues at the last committed phase.
 * @returns Once each active evacuation has progressed or is waiting for its host.
 */
export async function reconcileTransfers(signal: AbortSignal) {
  const active = await getDb().select().from(jobs)
    .where(and(eq(jobs.kind, "disable"), inArray(jobs.state, ["pending", "running"])));
  for (const job of active) {
    if (signal.aborted) return;
    try {
      await execute(job, signal);
    } catch {
      if (!signal.aborted) console.error("[harness] cloud transfer recovery pending", job.id);
    }
  }
}
