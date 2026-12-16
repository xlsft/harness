import type { SessionPatch, SessionTransport } from '~~/modules/rpc/runtime/types'
import { getLifecycle, type SessionOwner } from './lifecycle'
import type { SessionMeta, SessionState } from './types'

type MetadataPatch = Omit<SessionPatch, 'detachFromParent'>

type Owner = SessionOwner & {
  transport: Pick<SessionTransport, 'updateSession'> | null
  sessions: Record<string, SessionState>
  updateSession(id: string, patch: MetadataPatch): Promise<void>
}

type Field = keyof MetadataPatch
type Edit = { confirmed: string | boolean, pending: Map<number, string | boolean>, revision: number }

const edits = new WeakMap<SessionState, { version: number, fields: Map<Field, Edit> }>()
let revision = 0

/**
 * Capture which edits a list request can safely replace.
 * @param version Connection that requested the list.
 * @returns A merger that preserves only pending or more recent local fields.
 */
export function beginMetadataRead(version: number) {
  const started = revision
  return (session: SessionState, incoming: SessionMeta) => {
    const state = edits.get(session)
    const fields = state?.version === version ? state.fields : []
    for (const [field, edit] of fields) {
      if (edit.pending.size || edit.revision > started) Object.assign(incoming, { [field]: session.meta[field] })
    }
    session.meta = { ...session.meta, ...incoming }
  }
}

/** Apply and settle each user edit independently of unrelated fields in the server reply. */
export const metadataActions = {
  async updateSession(id: string, patch: MetadataPatch) {
    const session = this.sessions[id]
    const client = this.transport
    if (!session || !client) return
    const current = getLifecycle(this).observeConnection()
    const version = this.connectionVersion
    const state = edits.get(session)
    const fields = state?.version === version ? state.fields : new Map<Field, Edit>()
    edits.set(session, { version, fields })
    const request = ++revision
    const keys = (Object.keys(patch) as Field[]).filter(key => patch[key] !== undefined)
    for (const key of keys) {
      const edit = fields.get(key)
      if (!edit?.pending.size) fields.set(key, { confirmed: session.meta[key], pending: new Map(), revision: request })
      fields.get(key)!.pending.set(request, patch[key]!)
      Object.assign(session.meta, { [key]: patch[key] })
    }

    let reply
    try {
      reply = await client.updateSession(id, patch)
    } finally {
      for (const key of keys) {
        const edit = fields.get(key)!
        if (!edit.pending.delete(request) || !current()) continue
        if (reply) {
          edit.confirmed = reply[key]
          for (const older of edit.pending.keys()) if (older < request) edit.pending.delete(older)
        }
        edit.revision = ++revision
        const value = Array.from(edit.pending.values()).at(-1) ?? edit.confirmed
        Object.assign(session.meta, { [key]: value })
      }
    }
  },

  async setPinned(id: string, on: boolean) {
    await this.updateSession(id, { pinned: on })
  },

  async setUnread(id: string, on: boolean) {
    await this.updateSession(id, { unread: on })
  },

  async rename(id: string, title: string) {
    const t = title.trim()
    if (!t || t === this.sessions[id]?.meta.title) return
    await this.updateSession(id, { title: t })
  }
} satisfies ThisType<Owner>
