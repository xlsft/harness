import type { Balance } from "./balance.ts";
import type { LimitWindow } from "./headers.ts";

/**
 * @param readings Per-key results, including failed reads.
 * @returns Available funds in a single currency. A negative key contributes zero.
 */
export function combineBalances(readings: Balance[]): Balance | undefined {
  if (readings.length < 2) {
    const only = readings[0];
    return only?.balance === undefined ? only : { ...only, balance: Math.max(0, only.balance) };
  }
  const valid = readings.filter(b => !b.error && b.balance !== undefined);
  const first = valid[0];
  if (!first) return readings[0];
  if (valid.some(b => b.currency !== first.currency)) {
    return { currency: "", label: "", updated_at: first.updated_at, source: first.source, error: "Cannot combine different currencies" };
  }
  const sum = valid.reduce((n, b) => n + Math.max(0, b.balance!), 0);
  return {
    currency: first.currency,
    balance: Math.round(sum * 1e6) / 1e6,
    label: "combined balance",
    updated_at: valid.map(b => b.updated_at).sort()[0]!,
    source: first.source,
    reporting_keys: valid.length,
    enabled_keys: readings.length,
  };
}

/**
 * @param snapshots A list of windows per enabled key, including empty snapshots.
 * @returns Like windows grouped by label. Unknown usage contributes no invented capacity.
 */
export function combineWindows(snapshots: LimitWindow[][]): LimitWindow[] {
  if (snapshots.length < 2) return snapshots[0] ?? [];
  const groups = new Map<string, LimitWindow[]>();
  for (const windows of snapshots) {
    for (const window of windows) {
      const group = groups.get(window.label) ?? [];
      group.push(window);
      groups.set(window.label, group);
    }
  }
  return Array.from(groups, ([label, group]) => {
    const sum = (field: "remaining" | "limit") => group.every(w => w[field] !== undefined)
      ? group.reduce((n, w) => n + Math.max(0, w[field]!), 0)
      : undefined;
    const left = group.reduce((n, w) => n + Math.max(0, Math.min(100, 100 - w.used_percent)), 0);
    return {
      label,
      used_percent: 100 - left / group.length,
      remaining_percent: left,
      reporting_keys: group.length,
      enabled_keys: snapshots.length,
      resets_at: group.map(w => w.resets_at).filter(Boolean).sort()[0] ?? "",
      remaining: sum("remaining"),
      limit: sum("limit"),
    };
  });
}
