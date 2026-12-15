import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";

/** Host registration. */
export type HostRow = typeof schema.agentHost.$inferSelect;
/** Device reporting host availability. */
export type DeviceRow = typeof schema.agentHostDevice.$inferSelect;

/** A device that reported within this window counts as up; its reported load counts too. */
const reportFreshMs = () => envNumber("HARNESS_HOST_REPORT_FRESH_MS", 90_000);

/**
 * @param name Environment key for a positive relay setting.
 * @param def Default for a missing or invalid value.
 * @returns The configured number or its default.
 */
export function envNumber(name: string, def: number): number {
  const n = Number(process.env[name] ?? "");
  return Number.isFinite(n) && n > 0 ? n : def;
}

/**
 * @param id Host identifier.
 * @returns The registered host when present.
 */
export async function hostOf(id: string): Promise<HostRow | undefined> {
  const [row] = await getDb().select().from(schema.agentHost).where(eq(schema.agentHost.id, id));
  return row;
}

/**
 * @param userId Caller identity.
 * @param groupId Group controlling access to this host.
 * @returns Whether the caller belongs to that group.
 */
export async function inGroup(userId: string, groupId: string): Promise<boolean> {
  if (!groupId) return false;
  const m = schema.directoryGroupMember;
  const [row] = await getDb().select({ id: m.userId }).from(m).where(and(eq(m.groupId, groupId), eq(m.userId, userId)));
  return !!row;
}

/**
 * @param at Last device report.
 * @param now Reference time in milliseconds.
 * @returns Whether the device report still counts towards host availability.
 */
export function isFresh(at: Date | null | undefined, now = Date.now()): boolean {
  return !!at && now - at.getTime() < reportFreshMs();
}
