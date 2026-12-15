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
      const list = await transport.listSessions()
      if (transport !== this.transport || !accept()) return
      for (const info of list) {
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
      this.order = list.map(info => info.id)
    }
  } satisfies ThisType<ListOwner>
}
