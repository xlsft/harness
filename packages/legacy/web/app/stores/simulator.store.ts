import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { SimulatorFrameVM, SimulatorInputVM } from '~~/modules/rpc/runtime/types'

/** Exposes local simulator capabilities, frame subscriptions and device input. */
export const useSimulatorStore = defineStore('simulator', () => {
  const session = useSessionStore()
  const methods = {
    list: () => session.transport?.listSimulators?.(),
    boot: (id: string) => session.transport?.bootSimulator?.(id),
    shutdown: (id: string) => session.transport?.shutdownSimulator?.(id),
    async subscribe(id: string, receive: (frame: SimulatorFrameVM) => void, signal: AbortSignal) {
      await session.transport?.watchSimulator?.(id, receive, signal)
    },
    send: (id: string, input: SimulatorInputVM) => session.transport?.simulatorInput?.(id, input)
  }
  return { available: computed<boolean>(() => !!session.transport?.listSimulators), ...methods }
})
