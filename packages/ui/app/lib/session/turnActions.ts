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

/** Control the active turn and recover a stopped turn whose stream missed completion. */
export const turnActions = {
  isBusy(id: string) {
    return isBusyStatus(this.sessions[id]?.meta.status)
  },

  async rewind(id: string, messageId: string) {
    if (!this.transport) return
    let result: Awaited<ReturnType<SessionTransport['rewind']>>
    try {
      result = await this.transport.rewind(id, messageId, RewindMode.CODE_AND_CONVERSATION)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      if (/in progress|busy|not open|not found/i.test(message)) throw cause
      // Injected messages and sessions without file history can lack a code checkpoint.
      result = await this.transport.rewind(id, messageId, RewindMode.CONVERSATION)
    }
    if (result.restoredPrompt) this.drafts[id] = result.restoredPrompt
  },

  async interrupt(id: string) {
    if (!this.transport) return
    try {
      const result = await this.transport.interrupt(id)
      const session = this.sessions[id]
      if (!session) return
      if (result?.idle) return settleTurn(session)
      getLifecycle(this).defer(INTERRUPT_SETTLE_MS, () => {
        if (this.sessions[id] !== session || !isBusyStatus(session.meta.status) || hasPendingInput(session)) return
        this.restartStream(id)
      })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      const session = this.sessions[id]
      if (session && !session.meta.remote && /not open|not_found|not found/i.test(message)) return settleTurn(session)
      this.error = message
      if (isNetworkError(message)) this.connectionLost = true
    }
  },

  async setAutoContinue(id: string, on: boolean) {
    await this.transport?.setAutoContinue(id, on)
  }
} satisfies ThisType<Owner>
