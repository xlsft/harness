import type { SessionPatch, SessionTransport } from '~~/modules/rpc/runtime/types'
import type { SessionState } from './types'

type MetadataPatch = Omit<SessionPatch, 'detachFromParent'>

type Owner = {
  transport: Pick<SessionTransport, 'updateSession'> | null
  sessions: Record<string, SessionState>
  updateSession(id: string, patch: MetadataPatch): Promise<void>
}

/** Update the user-owned session fields. Parent relationships belong to history operations. */
export const metadataActions = {
  // Per-user state (pinned, unread, archived, title) lives on the harness server: the change shows at once and
  // is rolled back when the client refuses it.
  // (Detaching a sub-session goes through detach.)
  async updateSession(id: string, patch: MetadataPatch) {
    const s = this.sessions[id]
    if (!s || !this.transport) return
    const keys = (Object.keys(patch) as (keyof typeof patch)[]).filter(k => patch[k] !== undefined)
    const before = Object.fromEntries(keys.map(k => [k, s.meta[k]]))
    Object.assign(s.meta, Object.fromEntries(keys.map(k => [k, patch[k]])))
    try {
      const info = await this.transport.updateSession(id, patch)
      Object.assign(s.meta, { pinned: info.pinned, unread: info.unread, archived: info.archived, title: info.title })
    } catch (err) {
      Object.assign(s.meta, before)
      throw err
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
