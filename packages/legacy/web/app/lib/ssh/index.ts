const CLOUD_PREFIX = 'cloud:'

/** @returns The connection key issued by SshHostService for this instance. */
export function cloudHostId(instanceId: string) {
  return CLOUD_PREFIX + instanceId
}

/** @returns The bound cloud instance ID or undefined for a user-managed SSH host. */
export function cloudInstanceId(hostId?: string) {
  if (hostId?.startsWith(CLOUD_PREFIX)) return hostId.slice(CLOUD_PREFIX.length)
}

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
