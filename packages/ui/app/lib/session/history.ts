import type { SessionPatch, SessionTransport } from '~~/modules/rpc/runtime/types'
import { getLifecycle, type SessionOwner } from './lifecycle'
import { applyLiveInfo } from './reducer'
import { descendants } from './tree'
import type { SessionState } from './types'

type HistoryOwner = SessionOwner & {
  transport: Pick<SessionTransport, 'createSession' | 'updateSession' | 'deleteSession'> | null
  sessions: Record<string, SessionState>
  currentId: string
  order: string[]
  readonly orderedSessions: SessionState[]
  outbox: Record<string, unknown>
  effort: Record<string, unknown>
  open(id: string, resumed?: boolean): void
  updateSession(id: string, patch: Omit<SessionPatch, 'detachFromParent'>): Promise<void>
}

function observeSession(owner: HistoryOwner, id: string) {
  const session = owner.sessions[id]
  const lifecycle = getLifecycle(owner)
  const membership = lifecycle.membership
  return () => !lifecycle.disposed && membership === lifecycle.membership && owner.sessions[id] === session
}

function defineHistory<Actions>(actions: Actions & ThisType<HistoryOwner & Actions>) {
  return actions
}

/** Session history operations that preserve child conversations and resume listed sessions on demand. */
export const historyActions = defineHistory({
  // Makes a sub-session a top-level session (the client records it and syncs it).
  async detach(id: string) {
    const s = this.sessions[id]
    if (!s || !this.transport || !s.meta.parentId) return
    const current = observeSession(this, id)
    const before = s.meta.parentId
    s.meta.parentId = ''
    try {
      const info = await this.transport.updateSession(id, { detachFromParent: true })
      if (current()) s.meta.parentId = info.parentSessionId
    } catch (err) {
      if (current()) s.meta.parentId = before
      throw err
    }
  },

  // Sub-sessions of a session (any depth) that are listed.
  childrenOf(id: string) {
    return descendants(this.orderedSessions, id)
  },

  // Stops following the session here (it is being archived or deleted).
  forget(id: string) {
    const lifecycle = getLifecycle(this)
    lifecycle.clearRetry(id)
    lifecycle.listedIdleSince.delete(id)
    const stop = this.unsubscribers[id]
    stop?.(true)
    if (this.unsubscribers[id] === stop) Reflect.deleteProperty(this.unsubscribers, id)
    if (this.currentId === id) this.currentId = ''
  },

  // Hides the session from the sidebar; the client stops it. Its transcript stays and it can be unarchived.
  // Its sub-sessions are archived with it (they belong to its work; unarchiving brings each back).
  async archive(id: string) {
    const current = observeSession(this, id)
    const children = this.childrenOf(id).filter(c => !this.sessions[c]?.meta.archived)
    this.forget(id)
    await this.updateSession(id, { archived: true, pinned: false })
    for (const c of children) {
      if (!current()) return
      this.forget(c)
      await this.updateSession(c, { archived: true, pinned: false })
    }
  },

  // Deletes the session for good (client and server); it comes back when the client refuses.
  // Its direct sub-sessions are detached first and stay as top-level sessions: deleting cannot be undone, so it
  // never takes other conversations along.
  async deleteSession(id: string) {
    const transport = this.transport
    if (!this.sessions[id] || !transport) return
    const current = observeSession(this, id)
    for (const child of this.order.filter(x => this.sessions[x]?.meta.parentId === id)) {
      await this.detach(child)
      if (!current()) return
    }
    const at = this.order.indexOf(id)
    this.forget(id)
    if (!current()) return
    const finish = getLifecycle(this).membership.beginDeletion(id)
    this.order = this.order.filter(other => other !== id)
    try {
      await transport.deleteSession(id)
    } catch (error) {
      if (current() && at >= 0 && !this.order.includes(id)) this.order.splice(at, 0, id)
      throw error
    } finally {
      finish()
    }
    if (!current()) return
    Reflect.deleteProperty(this.sessions, id)
    Reflect.deleteProperty(this.outbox, id)
    Reflect.deleteProperty(this.effort, id)
  },

  // Runs a call that needs the session open on the client: a listed session that is not (the client restarted) is
  // reopened first, once.
  async whenOpen<T>(id: string, call: () => Promise<T>): Promise<T> {
    const client = this.transport
    const lifecycle = getLifecycle(this)
    const current = () => !lifecycle.disposed && this.transport === client
    try {
      return await call()
    } catch (e) {
      if (!current() || !/not open/i.test(e instanceof Error ? e.message : String(e))) throw e
      await this.resume(id)
      if (!current()) throw e
      return call()
    }
  },

  // Reopens a listed session on the client (callers at the same moment share one reopen).
  resume(id: string) {
    return getLifecycle(this).resume(id, () => this.doResume(id))
  },

  async doResume(id: string) {
    const s = this.sessions[id]
    if (!s || !this.transport) return
    const client = this.transport
    const info = await client.createSession({ cwd: s.meta.cwd, resumeSessionId: id })
    if (getLifecycle(this).disposed || client !== this.transport || this.sessions[id] !== s) return
    // Reopened, the session is idle whatever this state showed (a turn cut short by a client restart).
    applyLiveInfo(s, info)
    if (this.currentId === id) this.open(id, true)
  }
})
