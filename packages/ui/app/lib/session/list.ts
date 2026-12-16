import { MAIN_SESSION } from '~~/modules/rpc/runtime/scenario'
import type { SessionTransport } from '~~/modules/rpc/runtime/types'
import { getLifecycle, type SessionOwner } from './lifecycle'
import { beginMetadataRead } from './metadata'
import { createSessionState, sessionMeta } from './reducer'
import { statusName } from './protocol/status'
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
  isSessionMissing(id: string): boolean
  refreshList(): Promise<void>
  open(id: string): void
  reconcile(id: string, listed: Status): void
  isBusy(id: string): boolean
  quietly(request: Promise<unknown>): void
  updateSession(id: string, patch: { unread: boolean }): Promise<void>
}

/** Ordered session snapshots, selection and list reconciliation for one Pinia store. */
export const sessionIndex = {
  state: createListState,
  getters: {
    isSessionMissing(state: ListState) {
      return (id: string) => !state.sessions[id]
    },
    defaultSessionId(state: ListState): string | undefined {
      // Cached transcripts can outlive list membership, including during a pending deletion.
      return state.currentId || (state.order.includes(MAIN_SESSION) ? MAIN_SESSION : state.order[0])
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
    // Refresh work links even for listed IDs. Transcript references can reuse a known session.
    async openLinked(id: string, source: 'transcript' | 'work' = 'transcript', signal?: AbortSignal) {
      const current = getLifecycle(this).beginSelection()
      if (source === 'work' || this.isSessionMissing(id)) await this.refreshList()
      if (!current() || signal?.aborted) return false
      this.open(id)
      return true
    },

    async refreshList() {
      const transport = this.transport
      if (!transport) return
      const lifecycle = getLifecycle(this)
      const accept = lifecycle.beginRead('sessions')
      // Only IDs touched during this request override the server's order and metadata.
      const mergeMetadata = beginMetadataRead()
      const changed = new Set(lifecycle.deleting)
      lifecycle.listReads.add(changed)
      let list
      try {
        list = await transport.listSessions()
      } finally {
        lifecycle.listReads.delete(changed)
      }
      if (!accept()) return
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
        mergeMetadata(session, sessionMeta(info))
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
