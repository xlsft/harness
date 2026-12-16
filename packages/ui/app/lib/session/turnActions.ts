import { RewindRequest_Mode as RewindMode } from '~/gen/harness/agent/v1/agent_pb'
import type { SessionTransport } from '~~/modules/rpc/runtime/types'
import { getLifecycle, type SessionOwner } from './lifecycle'
import { settleTurn } from './reducer'
import { isNetworkError } from './streams'
import { hasPendingInput, isBusyStatus } from './turnState'
import type { SessionState } from './types'

/** Time allowed for a stopped turn to settle before requesting its live status. */
export const INTERRUPT_SETTLE_MS = 4000

type Owner = SessionOwner & {
  transport: Pick<SessionTransport, 'rewind' | 'interrupt' | 'setAutoContinue'> | null
  sessions: Record<string, SessionState>
  drafts: Record<string, string>
  error: string
  connectionLost: boolean
  restartStream(id: string): void
}

function captureSession(owner: Owner, id: string) {
  const client = owner.transport
  if (!client) return
  const lifecycle = getLifecycle(owner)
  const session = owner.sessions[id]
  const connected = lifecycle.observeConnection()
  const current = () => connected() && owner.sessions[id] === session
  return { client, lifecycle, session, current }
}

/** Control the active turn and recover a stopped turn whose stream missed completion. */
export const turnActions = {
  isBusy(id: string) {
    return isBusyStatus(this.sessions[id]?.meta.status)
  },

  async rewind(id: string, messageId: string) {
    const scope = captureSession(this, id)
    if (!scope) return
    // Injected messages and sessions without file history can lack a code checkpoint.
    for (const mode of [RewindMode.CODE_AND_CONVERSATION, RewindMode.CONVERSATION]) {
      let result: Awaited<ReturnType<SessionTransport['rewind']>>
      try {
        result = await scope.client.rewind(id, messageId, mode)
      } catch (cause) {
        if (!scope.current()) return
        const message = cause instanceof Error ? cause.message : String(cause)
        if (mode === RewindMode.CONVERSATION || /in progress|busy|not open|not found/i.test(message)) throw cause
        continue
      }
      if (scope.current() && result.restoredPrompt) this.drafts[id] = result.restoredPrompt
      return
    }
  },

  async interrupt(id: string) {
    const scope = captureSession(this, id)
    if (!scope) return
    const { session, client, lifecycle } = scope
    const started = session?.turnStartedAt
    // A queued prompt can start the next turn before either the reply or the recovery timer arrives.
    const current = () => scope.current() && session?.turnStartedAt === started
    try {
      const result = await client.interrupt(id)
      if (!session || !current()) return
      if (result?.idle) return settleTurn(session)
      lifecycle.defer(INTERRUPT_SETTLE_MS, () => {
        if (!current() || !isBusyStatus(session.meta.status) || hasPendingInput(session)) return
        this.restartStream(id)
      })
    } catch (cause) {
      if (!current()) return
      const message = cause instanceof Error ? cause.message : String(cause)
      if (session && !session.meta.remote && /not open|not_found|not found/i.test(message)) return settleTurn(session)
      this.error = message
      if (isNetworkError(message)) this.connectionLost = true
    }
  },

  async setAutoContinue(id: string, on: boolean) {
    await this.transport?.setAutoContinue(id, on)
  }
} satisfies ThisType<Owner>
