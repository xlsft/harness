// Session store: one SessionState per session, fed by the transport's Subscribe stream through the reducer.

import { newUuid } from '~~/modules/platform/identity'
import { creationActions } from '~/lib/session/creation'
import { createCommandState, defineCommandActions } from '~/lib/session/commands'
import { createOutboxState, defineOutboxActions } from '~/lib/session/outbox'
import { defineStore } from 'pinia'
import { getLifecycle } from '~/lib/session/lifecycle'
import { sessionIndex } from '~/lib/session/list'
import { streamActions } from '~/lib/session/streams'
import { turnActions } from '~/lib/session/turnActions'
import type { SessionInfo } from '~/gen/harness/agent/v1/agent_pb'
import { createSessionState, sessionMeta } from '~/lib/session/reducer'
import { connectionActions, createConnectionState } from '~/lib/session/connection'
import { historyActions } from '~/lib/session/history'
import { createDevicePreferenceState, devicePreferenceActions } from '~/lib/session/preferences'
import { metadataActions } from '~/lib/session/metadata'
import { requestActions } from '~/lib/session/requests'
import { sessionOptions } from '~/lib/session/options'

export { RAN_PREFIX } from '~/lib/session/commands'
export { STALL_MS } from '~/lib/session/subscription'
export { isNetworkError, RECONCILE_MS } from '~/lib/session/streams'
export { INTERRUPT_SETTLE_MS } from '~/lib/session/turnActions'

/** Preserve the session module's original identifier export for existing callers. */
export { newUuid }

export const useSessionStore = defineStore('sessions', {
  state: () => ({
    ...createConnectionState(),
    ...sessionOptions.state(),
    ...sessionIndex.state(),
    ...createOutboxState(),
    ...createDevicePreferenceState(),
    // Remote sessions the user chose to drive from here ("Continue via remote control"): the composer replaces
    // the "Running on <device>" notice while the session stays remote-controllable.
    remoteControl: {} as Record<string, boolean>,
    ...createCommandState(),
    unsubscribers: {} as Record<string, (replaced?: boolean) => void>
  }),

  getters: {
    ...sessionOptions.getters,
    ...sessionIndex.getters
  },

  actions: {
    ...sessionOptions.actions,
    ...connectionActions,
    ...creationActions,

    ...sessionIndex.actions,
    ...streamActions,

    open(id: string, resumed = false) {
      const s = this.sessions[id]
      if (!s) return
      getLifecycle(this).beginSelection()
      // A remote session without a stream shows a snapshot (or its relay stream ended): read it again from the start.
      if (s.meta.remote && !this.unsubscribers[id]) this.sessions[id] = createSessionState(id, s.meta)
      this.currentId = id
      if (this.sessions[id]!.meta.unread) this.quietly(this.updateSession(id, { unread: false }))
      this.trimStreams()
      this.subscribe(id, resumed)
      this.quietly(this.reconcileModel(id))
    },

    // After the client reopened a session (its folder changed): drop the old stream and state, read it again from
    // the start with the new info.
    reopen(info: SessionInfo) {
      const id = info.id
      this.unsubscribers[id]?.(true)
      Reflect.deleteProperty(this.unsubscribers, id)
      this.sessions[id] = createSessionState(id, sessionMeta(info))
      this.subscribe(id)
      this.quietly(this.reconcileModel(id))
    },

    // Drives a remote session from here through the relay: the composer replaces the notice, and a snapshot read
    // from the server is replaced by the live relay stream.
    continueRemotely(id: string) {
      const s = this.sessions[id]
      if (!s?.meta.remote || !s.meta.remoteControllable) return
      this.remoteControl[id] = true
      if (this.currentId === id && !this.unsubscribers[id]) this.open(id)
    },

    // Refresh work links even for listed IDs. Transcript references can reuse a known session.
    async openLinked(id: string, source: 'transcript' | 'work' = 'transcript') {
      const current = getLifecycle(this).beginSelection()
      if (source === 'work' || !this.sessions[id]) await this.refreshList()
      if (current()) this.open(id)
    },

    async resolveProposal(id: string, proposalId: string, action: 'start' | 'dismiss') {
      await this.transport?.resolveSessionProposal(id, proposalId, action)
      if (action === 'start') await this.refreshList()
    },

    // Reports a failed background call (an unread mark) instead of throwing.
    quietly(p: Promise<unknown>) {
      p.catch((err) => {
        this.error = err instanceof Error ? err.message : String(err)
      })
    },

    ...metadataActions,
    ...historyActions,

    ...turnActions,
    ...defineCommandActions(newUuid),
    ...defineOutboxActions(newUuid),

    ...requestActions,

    ...devicePreferenceActions,

    // The client decides: the switch shows what SessionInfo.keep_awake says.
    async setKeepAwake(id: string, enabled: boolean) {
      await this.transport?.setKeepAwake(id, enabled)
    },

    // The session relay switch: shows at once, rolled back when the client refuses it (the caller reports the error).
    async setSessionRelay(id: string, on: boolean) {
      const s = this.sessions[id]
      if (!s || !this.transport) return
      const prev = s.meta.relayEnabled
      s.meta.relayEnabled = on
      try {
        const info = await this.transport.setSessionRelay(id, on)
        Object.assign(s.meta, { relayEnabled: info.relayEnabled, relayAvailable: info.relayAvailable, relayReason: info.relayUnavailableReason })
      } catch (err) {
        if (s.meta.relayEnabled === on) s.meta.relayEnabled = prev
        throw err
      }
    },

    async answerWorktreeSetup(id: string, setupId: string, accept: boolean) {
      await this.transport?.answerWorktreeSetup(id, setupId, accept)
    }
  }
})
