// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import UiEmpty from '~~/modules/ui/components/feedback/empty/Empty.vue'
import UiPanel from '~~/modules/ui/components/layout/panel/Panel.vue'
import SimulatorPane from '~/components/simulator/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'
import type { SimulatorFrameVM } from '~~/modules/rpc/runtime/types'

const connection = reactive({ version: 1 })
const simulator = {
  available: true,
  boot: vi.fn(),
  shutdown: vi.fn(),
  list: vi.fn(),
  send: vi.fn(),
  subscribe: vi.fn<(id: string, receive: (frame: SimulatorFrameVM) => void, signal: AbortSignal) => Promise<void>>()
}
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~/stores/simulator.store', () => ({ useSimulatorStore: () => simulator }))

function list(...ids: string[]) {
  return {
    devices: ids.map(udid => ({ udid, name: udid, runtimeName: 'iOS', state: 'Booted' })),
    unavailable: ''
  }
}

function frame(name: string) {
  return { url: `blob:${name}`, width: 390, height: 844 }
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  connection.version = 1
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  for (const [name, value] of Object.entries({ tt, ref, computed, watch, onBeforeUnmount })) vi.stubGlobal(name, value)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  simulator.list.mockResolvedValue(list('phone', 'tablet'))
  simulator.subscribe.mockImplementation(async (id, receive, signal) => {
    receive(frame(id))
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function mountPane(remote = false) {
  return mount(SimulatorPane, {
    props: { session: createSessionState('first', { remote }) },
    global: {
      mocks: { tt },
      components: { UiPanel, UiEmpty },
      stubs: {
        UiIcon: true,
        UiButton: { template: '<button><slot /></button>' },
        UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' },
        UiNotice: { template: '<div role="alert"><slot /></div>' },
        UiLoader: true,
        UiSelect: {
          props: ['modelValue', 'options'],
          template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in options" :key="item.value" :value="item.value">{{ item.label }}</option></select>'
        }
      }
    }
  })
}

it('stops the local stream and discards queued text when the session becomes remote', async () => {
  const pane = mountPane()
  await flushPromises()
  const [, receive, signal] = simulator.subscribe.mock.calls[0]!
  await pane.get('[tabindex]').trigger('keydown', { key: 'a' })
  await pane.setProps({ session: createSessionState('first', { remote: true }) })
  expect(signal.aborted).toBe(true)
  expect(pane.find('img').exists()).toBe(false)
  expect(pane.find('select').exists()).toBe(false)
  expect(pane.text()).toContain('only be used from the machine')
  receive(frame('late'))
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:phone')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:late')
  vi.advanceTimersByTime(200)
  expect(simulator.send).not.toHaveBeenCalled()
})

it('loads devices on return from a remote session and ignores old list responses', async () => {
  const delayed = Promise.withResolvers<ReturnType<typeof list>>()
  simulator.list.mockReturnValueOnce(delayed.promise)
  const pane = mountPane(true)
  expect(simulator.list).not.toHaveBeenCalled()
  await pane.setProps({ session: createSessionState('second') })
  await pane.setProps({ session: createSessionState('third') })
  await flushPromises()
  delayed.resolve(list('retired'))
  await flushPromises()
  expect(simulator.list).toHaveBeenCalledTimes(2)
  expect(simulator.subscribe).toHaveBeenCalledOnce()
  expect(pane.get('img').attributes('src')).toBe('blob:phone')
})

it('waits for a new device list after reconnecting and rejects stale input failures', async () => {
  const pane = mountPane()
  await flushPromises()
  const failing = Promise.withResolvers<undefined>()
  simulator.send.mockReturnValueOnce(failing.promise)
  await pane.get('[aria-label="Home"]').trigger('click')
  const delayed = Promise.withResolvers<ReturnType<typeof list>>()
  simulator.list.mockReturnValueOnce(delayed.promise)
  connection.version = 2
  await nextTick()
  expect(simulator.subscribe.mock.calls[0]![2].aborted).toBe(true)
  expect(simulator.subscribe).toHaveBeenCalledOnce()
  expect(pane.find('img').exists()).toBe(false)
  delayed.resolve(list('replacement'))
  failing.reject(new Error('obsolete input'))
  await flushPromises()
  expect(pane.find('[role="alert"]').exists()).toBe(false)
  expect(pane.get('img').attributes('src')).toBe('blob:replacement')
})

it('never transfers a pending key batch to a different device', async () => {
  const pane = mountPane()
  await flushPromises()
  await pane.get('[tabindex]').trigger('keydown', { key: 'a' })
  await pane.get('select').setValue('tablet')
  await flushPromises()
  await pane.get('[tabindex]').trigger('keydown', { key: 'b' })
  vi.advanceTimersByTime(200)
  expect(simulator.send).toHaveBeenCalledExactlyOnceWith('tablet', { kind: 'text', text: 'b' })
})

it('reconciles the same device stream once after each power change', async () => {
  const pane = mountPane()
  await flushPromises()
  const [, receive, signal] = simulator.subscribe.mock.calls[0]!
  const stopped = list('phone')
  stopped.devices[0]!.state = 'Shutdown'
  simulator.list.mockResolvedValueOnce(stopped)
  await pane.findAll('button').find(button => button.text() === 'Shut down')!.trigger('click')
  await flushPromises()
  expect(simulator.shutdown).toHaveBeenCalledExactlyOnceWith('phone')
  expect(signal.aborted).toBe(true)
  expect(pane.find('img').exists()).toBe(false)
  await pane.findAll('button').find(button => button.text() === 'Boot')!.trigger('click')
  await flushPromises()
  expect(simulator.boot).toHaveBeenCalledExactlyOnceWith('phone')
  expect(simulator.list).toHaveBeenCalledTimes(3)
  expect(simulator.subscribe).toHaveBeenCalledTimes(2)
  receive(frame('obsolete'))
  await nextTick()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:obsolete')
  expect(pane.get('img').attributes('src')).toBe('blob:phone')
})

it('ignores a late shutdown completion instead of refreshing another session', async () => {
  const pane = mountPane()
  await flushPromises()
  const delayed = Promise.withResolvers<undefined>()
  simulator.shutdown.mockReturnValueOnce(delayed.promise)
  await pane.findAll('button').find(button => button.text() === 'Shut down')!.trigger('click')
  await pane.setProps({ session: createSessionState('second') })
  await flushPromises()
  expect(simulator.list).toHaveBeenCalledTimes(2)
  delayed.resolve(undefined)
  await flushPromises()
  expect(simulator.list).toHaveBeenCalledTimes(2)
})

it('retires the current frame, stream and pending input on unmount', async () => {
  const pane = mountPane()
  await flushPromises()
  const [, receive, signal] = simulator.subscribe.mock.calls[0]!
  receive(frame('next'))
  await pane.get('[tabindex]').trigger('keydown', { key: 'x' })
  pane.unmount()
  receive(frame('late'))
  vi.advanceTimersByTime(200)
  expect(signal.aborted).toBe(true)
  expect(simulator.send).not.toHaveBeenCalled()
  expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([['blob:phone'], ['blob:next'], ['blob:late']])
})

it('stops polling a disconnected transport and starts fresh after reconnecting', async () => {
  const pane = mountPane()
  await flushPromises()
  connection.version = 0
  await nextTick()
  expect(simulator.subscribe.mock.calls[0]![2].aborted).toBe(true)
  expect(simulator.list).toHaveBeenCalledOnce()
  expect(pane.find('img').exists()).toBe(false)
  connection.version = 2
  await flushPromises()
  expect(simulator.list).toHaveBeenCalledTimes(2)
  expect(pane.get('img').attributes('src')).toBe('blob:phone')
})

it('allows refresh to retry a failed stream of the same device', async () => {
  simulator.subscribe.mockRejectedValueOnce(new Error('stream failed'))
  const pane = mountPane()
  await flushPromises()
  expect(pane.get('[role="alert"]').text()).toContain('stream failed')
  await pane.get('[aria-label="Refresh"]').trigger('click')
  await flushPromises()
  expect(simulator.subscribe).toHaveBeenCalledTimes(2)
  expect(pane.find('[role="alert"]').exists()).toBe(false)
  expect(pane.get('img').attributes('src')).toBe('blob:phone')
})

async function mountScreen() {
  const pane = mountPane()
  await flushPromises()
  const screen = pane.get('[tabindex]')
  Object.defineProperty(screen.element, 'setPointerCapture', { value: vi.fn() })
  vi.spyOn(pane.get('img').element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 200))
  return { pane, screen }
}

it.each(['pointercancel', 'lostpointercapture'])('discards a gesture after %s without losing typed text', async (event) => {
  const { screen } = await mountScreen()
  await screen.trigger('keydown', { key: 'a' })
  const point = { button: 0, pointerId: 1, clientX: 20, clientY: 30 }
  await screen.trigger('pointerdown', point)
  await screen.trigger(event, point)
  await screen.trigger('pointerup', point)
  vi.advanceTimersByTime(200)
  expect(simulator.send).toHaveBeenCalledExactlyOnceWith('phone', { kind: 'text', text: 'a' })
})

it('requires the same pointer to start and finish a simulator gesture', async () => {
  const { screen } = await mountScreen()
  const point = { button: 0, pointerId: 1, clientX: 20, clientY: 30 }
  const other = { ...point, pointerId: 2, clientX: 60 }
  await screen.trigger('pointerdown', point)
  await screen.trigger('pointerdown', other)
  await screen.trigger('pointerup', other)
  expect(simulator.send).not.toHaveBeenCalled()
  await screen.trigger('pointerup', point)
  expect(simulator.send).toHaveBeenCalledExactlyOnceWith('phone', { kind: 'tap', x: 0.2, y: 0.15, durationMs: 0 })
})

it('does not turn an old press into a tap on a newly selected device', async () => {
  const { pane, screen } = await mountScreen()
  await screen.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 20, clientY: 30 })
  await pane.get('select').setValue('tablet')
  await flushPromises()
  await pane.get('[tabindex]').trigger('pointerup', { pointerId: 1, clientX: 20, clientY: 30 })
  expect(simulator.send).not.toHaveBeenCalled()
})

it('never subscribes after a delayed device list resolves past unmount', async () => {
  const pending = Promise.withResolvers<ReturnType<typeof list>>()
  simulator.list.mockReturnValueOnce(pending.promise)
  const pane = mountPane()
  pane.unmount()
  pending.resolve(list('old'))
  await flushPromises()
  expect(simulator.subscribe).not.toHaveBeenCalled()
})

it('distinguishes an empty device list from a simulator awaiting boot', async () => {
  simulator.list.mockResolvedValueOnce(list())
  const pane = mountPane()
  await flushPromises()
  expect(pane.getComponent(UiEmpty).text()).toContain('No simulators on this Mac')
  simulator.list.mockResolvedValueOnce({ devices: [{ udid: 'phone', name: 'Phone', runtimeName: 'iOS', state: 'Shutdown' }], unavailable: '' })
  await pane.get('[aria-label="Refresh"]').trigger('click')
  await flushPromises()
  expect(pane.getComponent(UiEmpty).text()).toContain('Boot the device')
  expect(simulator.subscribe).not.toHaveBeenCalled()
})

it('shares a clock across panes and expires the selected device activity after four seconds', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
  const first = mountPane()
  const second = mountPane()
  await flushPromises()
  const session = createSessionState('first')
  session.simulatorActivity = { udid: 'phone', action: 'Tap', at: Date.now() }
  await first.setProps({ session })
  expect(first.text()).toContain('Agent: Tap')
  expect(vi.getTimerCount()).toBe(1)
  second.unmount()
  vi.advanceTimersByTime(3000)
  await nextTick()
  expect(first.text()).toContain('Agent: Tap')
  vi.advanceTimersByTime(1000)
  await nextTick()
  expect(first.text()).not.toContain('Agent: Tap')
  first.unmount()
  expect(vi.getTimerCount()).toBe(0)
})
