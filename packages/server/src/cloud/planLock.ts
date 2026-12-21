import { and, inArray } from "drizzle-orm";
import { schema, type Db } from "../db/index.ts";
import { ApiError } from "../lib/errors.ts";

/** @param db Admission transaction holding all host locks in ID order.
 * @throws When a reinstall, removal or evacuation still owns a transient reservation.
 */
export async function assertNoActivePlan(db: Db) {
  const op = schema.cloudOperation;
  const [active] = await db.select({ id: op.id }).from(op)
    .where(and(inArray(op.kind, ["disable", "reinstall", "remove"]), inArray(op.state, ["pending", "running"]))).limit(1);
  if (active) throw new ApiError("conflict", "A cloud plan is still in progress");
}

/**
 * @param db Current inventory snapshot or locked admission transaction.
 * @param rows Reservations on the authoritative hosts.
 * @returns Both copies of each moving instance until the old disk is retired.
 */
export async function reservations(db: Db, rows: (typeof schema.cloudInstance.$inferSelect)[]) {
  const op = schema.cloudOperation;
  const jobs = await db.select({ id: op.id, source: op.hostId, transfer: op.transfer }).from(op)
    .where(and(inArray(op.kind, ["disable", "remove"]), inArray(op.state, ["pending", "running"])));
  const allocated = [...rows];
  const draining = new Set<string>();
  const participants = new Set<string>();
  for (const job of jobs) {
    draining.add(job.source);
    participants.add(job.source);
    for (const move of job.transfer?.moves ?? []) {
      participants.add(move.destinationHostId);
      const row = rows.find(i => i.id === move.instanceId && i.operationId === job.id);
      if (!row) continue;
      allocated.push({ ...row, hostId: row.hostId === job.source ? move.destinationHostId : job.source });
    }
  }
  return { allocated, draining, participants };
}
