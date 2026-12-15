import { MAIN_SESSION } from '~~/modules/rpc/runtime/scenario'
import type { SessionTransport } from '~~/modules/rpc/runtime/types'
import { getLifecycle, type SessionOwner } from './lifecycle'
import { createSessionState, sessionMeta, statusName } from './reducer'
import type { SessionState, Status } from './types'

function createListState() {
  return {
    order: [] as string[],
    sessions: {} as Record<string, SessionState>,
    currentId: ''
  }
}

type ListState = ReturnType<typeof createListState>

type ListOwner = SessionOwner & ListState & {
  transport: Pick<SessionTransport, 'listSessions'> | null
  reconcile(id: string, listed: Status): void
  isBusy(id: string): boolean
  quietly(request: Promise<unknown>): void
  updateSession(id: string, patch: { unread: boolean }): Promise<void>
}

type MembershipOwner = SessionOwner & Pick<ListState, 'order'>

const memberships = new WeakMap<MembershipOwner, { reads: Set<Set<string>>, deleting: Set<string> }>()

function membership(owner: MembershipOwner) {
  let state = memberships.get(owner)
  if (!state) {
    state = { reads: new Set(), deleting: new Set() }
    memberships.set(owner, state)
  }
  return state
}

/** Coordinate local session insertion and optimistic removal with in-flight list reads. */
export const sessionMembership = {
  /**
   * Put a new session first and protect it from older polls.
   * @param owner Store displaying the session.
   * @param id Created or forked session ID.
   */
  prepend(owner: MembershipOwner, id: string) {
    for (const read of membership(owner).reads) read.add(id)
    owner.order = [id, ...owner.order.filter(other => other !== id)]
  },

  /**
   * Hide a session until the client confirms deletion, restoring its position on refusal.
   * @param owner Store displaying the session.
   * @param id Session being deleted.
   * @param request Submit deletion to the owning client.
   */
  async remove(owner: MembershipOwner, id: string, request: () => Promise<void>) {
    const state = membership(owner)
    const at = owner.order.indexOf(id)
    for (const read of state.reads) read.add(id)
    state.deleting.add(id)
    owner.order = owner.order.filter(other => other !== id)
    try {
      await request()
    } catch (error) {
      if (at >= 0 && !owner.order.includes(id)) owner.order = [...owner.order.slice(0, at), id, ...owner.order.slice(at)]
      throw error
    } finally {
      state.deleting.delete(id)
    }
  }
}

/** Ordered session snapshots, selection and list reconciliation for one Pinia store. */
export const sessionIndex = {
  state: createListState,
  getters: {
    defaultSessionId(state: ListState): string | undefined {
      return state.currentId || (state.sessions[MAIN_SESSION] ? MAIN_SESSION : state.order[0])
    },
    current(state: ListState): SessionState | undefined {
      return state.sessions[state.currentId]
    },
    orderedSessions(state: ListState): SessionState[] {
      return state.order.map(id => state.sessions[id]!).filter(Boolean)
    },
    sessionList(this: { orderedSessions: SessionState[] }): SessionState[] {
      return this.orderedSessions.filter(session => !session.meta.archived)
    }
  },
  actions: {
    async refreshList() {
      const transport = this.transport
      if (!transport) return
      const accept = getLifecycle(this).beginRead('sessions')
      const { reads, deleting } = membership(this)
      // Only IDs touched during this request override the server's order and metadata.
      const changed = new Set(deleting)
      reads.add(changed)
      let list
      try {
        list = await transport.listSessions()
      } finally {
        reads.delete(changed)
      }
      if (transport !== this.transport || !accept()) return
      const order: string[] = []
      for (const info of list) {
        if (changed.has(info.id)) continue
        order.push(info.id)
        const session = this.sessions[info.id]
        if (!session) {
          this.sessions[info.id] = createSessionState(info.id, sessionMeta(info))
          continue
        }
        // A live stream owns its metadata. The listing only provides a recovery signal.
        if (this.unsubscribers[info.id]) {
          this.reconcile(info.id, statusName(info.status))
          continue
        }
        const wasBusy = this.isBusy(info.id)
        session.meta = { ...session.meta, ...sessionMeta(info) }
        if (wasBusy && session.meta.status === 'idle' && this.currentId !== info.id && !session.meta.unread && !session.meta.remote) {
          this.quietly(this.updateSession(info.id, { unread: true }))
        }
      }
      if (changed.size) {
        this.order.forEach((id, index) => {
          if (changed.has(id)) order.splice(index, 0, id)
        })
      }
      this.order = order
    }
  } satisfies ThisType<ListOwner>
}
