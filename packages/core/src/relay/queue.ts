import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { HostWorkState } from "../gen/harness/relay/v1/hosts_pb.ts";
import { newId } from "../lib/ids.ts";

/** Persisted host work item. */
export type WorkRow = typeof schema.hostWork.$inferSelect;

/** How long work waits for its host. */
export const WORK_TTL_MS = 24 * 3_600_000;

const waiters = new Map<string, Set<() => void>>();

/** Clear pending host subscriptions between tests. */
export function resetWaiters(): void {
  waiters.clear();
}

/**
 * @param hostId Host whose waiting workers should resume.
 */
export function wake(hostId: string): void {
  for (const fn of waiters.get(hostId) ?? []) fn();
}

/**
 * @param hostId Host being watched.
 * @param ms Maximum wait in milliseconds.
 * @param signal Cancellation of the current poll.
 * @returns Completion on wake-up, timeout or cancellation.
 */
export function waitForChange(hostId: string, ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const set = waiters.get(hostId) ?? new Set();
    waiters.set(hostId, set);
    const done = () => {
      clearTimeout(timer);
      set.delete(done);
      signal?.removeEventListener("abort", done);
      if (!set.size) waiters.delete(hostId);
      resolve();
    };
    const timer = setTimeout(done, ms);
    set.add(done);
    signal?.addEventListener("abort", done);
    if (signal?.aborted) done();
  });
}

type WorkInsert = Omit<typeof schema.hostWork.$inferInsert, "id" | "state" | "createdAt" | "updatedAt" | "expiresAt">;

/**
 * @param v Work to enqueue.
 * @param opts Optional initial state and expiration delay.
 * @returns The inserted work or the original for a repeated idempotency key.
 */
export async function insertWork(v: WorkInsert, opts?: { state?: HostWorkState; ttlMs?: number }): Promise<WorkRow> {
  const db = getDb();
  const w = schema.hostWork;
  const now = new Date();
  const [row] = await db
    .insert(w)
    .values({ ...v, id: newId("hwk"), state: opts?.state ?? HostWorkState.QUEUED, createdAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + (opts?.ttlMs ?? WORK_TTL_MS)) })
    .onConflictDoNothing()
    .returning();
  wake(v.hostId);
  if (row) return row;
  // The same key again: a redelivered webhook, or a hand-over that was cut short.
  const [same] = await db.select().from(w).where(and(eq(w.userId, v.userId), eq(w.idempotencyKey, v.idempotencyKey!)));
  return same!;
}
