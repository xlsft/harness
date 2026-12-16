const SSH_STORAGE_KEY = 'harness.sshHost'

/** The session storage record kept across a window reload. */
export interface ActiveSshHost {
  hostId: string
  name: string
}

/**
 * @param storage Window storage containing the last selected host.
 * @returns The selected host when the persisted record is readable.
 */
export function readActiveHost(storage: Pick<Storage, 'getItem'> | undefined = globalThis.sessionStorage): ActiveSshHost | null {
  try {
    const v = JSON.parse(storage?.getItem(SSH_STORAGE_KEY) ?? 'null')
    return v && typeof v.hostId === 'string' ? { hostId: v.hostId, name: String(v.name ?? '') } : null
  } catch {
    return null
  }
}

/**
 * @param host Selected host or null to resume locally.
 * @param storage Window storage for the next reload.
 */
export function writeActiveHost(host: ActiveSshHost | null, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = globalThis.sessionStorage) {
  if (host) storage?.setItem(SSH_STORAGE_KEY, JSON.stringify(host))
  else storage?.removeItem(SSH_STORAGE_KEY)
}
