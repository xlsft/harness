let uid = 0

/**
 * @returns A per-operation identifier, including on hosts without randomUUID.
 * The fallback only distinguishes operations within the current page.
 */
export function newUuid(): string {
  uid += 1
  return (globalThis.crypto?.randomUUID?.() ?? `ui-${Date.now()}-${uid}`)
}
