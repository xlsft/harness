import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { AttemptState, HostWorkState } from "../gen/harness/relay/v1/hosts_pb.ts";
import type { WorkRow } from "./queue.ts";

type AttemptRow = typeof schema.attempt.$inferSelect;

/**
 * @param groupId Group whose concurrency limit applies.
 * @returns Whether there is capacity for another running attempt.
 */
export async function canClaimAttempt(groupId: string): Promise<boolean> {
  const db = getDb();
  const [g] = await db.select({ parallel: schema.attemptGroup.parallel }).from(schema.attemptGroup).where(eq(schema.attemptGroup.id, groupId));
  if (!g) return true;
  const a = schema.attempt;
  const w = schema.hostWork;
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(a)
    .innerJoin(w, eq(w.id, a.workId))
    .where(and(eq(a.groupId, groupId), eq(a.state, AttemptState.RUNNING), inArray(w.state, [HostWorkState.CLAIMED, HostWorkState.RUNNING])));
  return n < g.parallel;
}

/**
 * @param work Host work identifying the attempt, session and branch.
 * @param update State and error reported by the host.
 * @returns Completion of the matching attempt update.
 */
export async function setAttemptFromWork(work: Pick<WorkRow, "attemptGroupId" | "attemptIndex" | "sessionId" | "branch">, update: { state?: AttemptState; error?: string }): Promise<void> {
  const db = getDb();
  const [row] = await db.select().from(schema.attempt).where(and(eq(schema.attempt.groupId, work.attemptGroupId), eq(schema.attempt.index, work.attemptIndex)));
  if (!row) return;
  const set: Partial<AttemptRow> = { updatedAt: new Date() };
  if (work.sessionId) set.sessionId = work.sessionId;
  if (work.branch) set.branch = work.branch;
  if (update.error) set.error = update.error.slice(0, 2000);
  if (update.state !== undefined && row.state !== AttemptState.DISCARDED && (row.state !== AttemptState.DISCARDING || update.state === AttemptState.DISCARDED)) {
    // A claim after a lost lease does not undo an attempt that already finished its turn.
    if (!(update.state === AttemptState.RUNNING && row.state === AttemptState.IDLE)) set.state = update.state;
  }
  await db.update(schema.attempt).set(set).where(and(eq(schema.attempt.groupId, row.groupId), eq(schema.attempt.index, row.index)));
}
