import { createHash } from "node:crypto";

/**
 * @param providerId Provider owning the snapshot.
 * @param key Actual key used, including on failover.
 * @returns An internal cache id with no plaintext key. Rotated keys cannot inherit stale snapshots.
 */
export function resolveCacheId(providerId: string, key?: string) {
  return key ? providerId + "\0" + createHash("sha256").update(key).digest("hex") : providerId;
}

/**
 * @param cache Per-key snapshots.
 * @param providerId Provider to invalidate, or all providers when omitted.
 */
export function clearSnapshots<T>(cache: Map<string, T>, providerId?: string) {
  if (providerId === undefined) return cache.clear();
  for (const id of cache.keys()) if (id === providerId || id.startsWith(providerId + "\0")) cache.delete(id);
}
