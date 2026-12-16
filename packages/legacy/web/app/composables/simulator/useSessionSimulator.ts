import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { createSimulatorInput } from '~/lib/simulator/input'
import { errorText } from '~/lib/error'
import type { SessionState } from '~/lib/session/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useSimulatorStore } from '~/stores/simulator.store'
import type { SimulatorDeviceVM, SimulatorFrameVM, SimulatorInputVM } from '~~/modules/rpc/runtime/types'

/**
 * Owns device commands and the selected simulator's frame stream for a local session.
 * @param session Session displayed by the pane.
 * @returns Device selection, current frame and commands scoped to this connection.
 */
export function useSessionSimulator(session: () => SessionState) {
  const simulator = useSimulatorStore()
  const connection = useConnectionStore()
  const devices = shallowRef<SimulatorDeviceVM[]>([])
  const udid = ref<string>('')
  const frame = shallowRef<SimulatorFrameVM>()
  const state = ref<{ unavailable?: string, error?: string, loading?: boolean, busy?: boolean }>({})
  let generation = 0
  let stream: { id: string, controller: AbortController } | undefined

  const methods = {
    async updateDevices(action?: 'boot' | 'shutdown') {
      if (pending.value || (action && !udid.value)) return
      if (!available.value) {
        state.value.unavailable = tt('The iOS Simulator can only be used from the machine that runs this session.')
        return
      }
      const current = generation
      state.value.error = undefined
      try {
        if (action) {
          state.value.busy = true
          await simulator[action](udid.value)
          if (current !== generation) return
        }
        state.value.loading = true
        const result = await simulator.list()
        if (current !== generation || !result) return
        devices.value = result.devices
        state.value.unavailable = result.unavailable || undefined
        if (!devices.value.some(device => device.udid === udid.value)) {
          const preferred = devices.value.find(device => device.state === 'Booted') ?? devices.value[0]
          udid.value = preferred?.udid ?? ''
        } else {
          void methods.updateStream()
        }
      } catch (error) {
        if (current === generation) state.value.error = errorText(error)
      } finally {
        if (current === generation) {
          state.value.loading = undefined
          state.value.busy = undefined
        }
      }
    },
    async send(input: SimulatorInputVM) {
      const id = activeDevice.value
      if (!id) return
      const current = generation
      const owner = stream
      try {
        await simulator.send(id, input)
      } catch (error) {
        if (current === generation && id === activeDevice.value && owner === stream) state.value.error = errorText(error)
      }
    },
    release(previous?: SimulatorFrameVM) {
      if (previous?.url.startsWith('blob:')) URL.revokeObjectURL(previous.url)
    },
    stopStream() {
      if (!stream) return
      stream.controller.abort()
      stream = undefined
      input.reset()
      methods.release(frame.value)
      frame.value = undefined
    },
    async updateStream() {
      const id = activeDevice.value
      if (id === stream?.id) return
      methods.stopStream()
      if (!id) return
      const controller = new AbortController()
      stream = { id, controller }
      try {
        await simulator.subscribe(id, (next) => {
          if (controller.signal.aborted) return methods.release(next)
          methods.release(frame.value)
          frame.value = next
        }, controller.signal)
      } catch (error) {
        if (!controller.signal.aborted) state.value.error = errorText(error)
      } finally {
        if (!controller.signal.aborted) methods.stopStream()
      }
    },
    invalidate() {
      generation++
      methods.stopStream()
    }
  }

  const img = shallowRef<HTMLImageElement | null>(null)
  const input = createSimulatorInput(() => frame.value && img.value, methods.send)
  const available = computed<boolean>(() => !!connection.version && !session().meta.remote && simulator.available)
  const pending = computed<boolean>(() => !!state.value.busy || !!state.value.loading)
  const booted = computed<boolean>(() => devices.value.find(device => device.udid === udid.value)?.state === 'Booted')
  const activeDevice = computed<string | undefined>(() => available.value && !state.value.unavailable && booted.value ? udid.value : undefined)

  watch(udid, methods.updateStream, { flush: 'sync' })
  watch([() => session().meta.id, () => connection.version, available], () => {
    methods.invalidate()
    devices.value = []
    udid.value = ''
    state.value = {}
    void methods.updateDevices()
  }, { immediate: true, flush: 'sync' })
  onBeforeUnmount(methods.invalidate)

  return {
    available, pending, booted, state, devices, udid, frame,
    refresh: () => methods.updateDevices(), power: methods.updateDevices, input, img
  }
}
