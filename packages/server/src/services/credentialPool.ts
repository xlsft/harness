import type { ProviderCredentialRuntime } from "./providers.ts";

// Leases stay live through streaming. Only opaque credential ids survive a request.
const active = new Map<string, number>();
const recent = new Map<string, number>();
let sequence = 0;

/**
 * @param candidates Remaining distinct credentials, in priority order.
 * @returns A lease on the least busy key. Equal loads rotate by oldest assignment.
 */
export function acquireCredential(candidates: ProviderCredentialRuntime[]) {
  const load = (id: string) => active.get(id) ?? 0;
  const age = (id: string) => recent.get(id) ?? 0;
  const credential = candidates.reduce((best, next) => {
    const difference = load(next.id) - load(best.id);
    return difference < 0 || (difference === 0 && age(next.id) < age(best.id)) ? next : best;
  });
  const { id } = credential;
  active.set(id, load(id) + 1);
  recent.set(id, ++sequence);
  let released = false;
  return {
    credential,
    release() {
      if (released) return;
      released = true;
      if (load(id) <= 1) active.delete(id);
      else active.set(id, load(id) - 1);
    },
  };
}

/** @param id Removed credential's opaque id. Outstanding leases release independently. */
export function forgetCredential(id: string) {
  recent.delete(id);
}
