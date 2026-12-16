// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Emulator from '~/components/terminal/Emulator.vue'

const screen = vi.hoisted(() => ({
  open: vi.fn(), dispose: vi.fn(), write: vi.fn(), reset: vi.fn(), loadAddon: vi.fn(), refresh: vi.fn(),
  onData: vi.fn(), onResize: vi.fn(), onTitleChange: vi.fn(), cols: 80, rows: 24
}))
const fit = vi.hoisted(() => vi.fn())
vi.mock('@xterm/xterm', () => ({ Terminal: vi.fn(function () {
  return screen
}) }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class {
  fit = fit
} }))
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class {
  onContextLoss = vi.fn()
} }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: vi.fn() }))
vi.mock('~~/modules/platform/desktop', () => ({ openExternal: vi.fn() }))

enableAutoUnmount(afterEach)
beforeEach(() => {
  const useAppearance = () => ({ theme: ref({ tokens: {} }), appearance: ref({}) })
  for (const [key, value] of Object.entries({ useAppearance, ref })) vi.stubGlobal(key, value)
  for (const subscribe of [screen.onData, screen.onResize, screen.onTitleChange]) subscribe.mockReturnValue({ dispose: vi.fn() })
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: vi.fn().mockResolvedValue([]) } })
})
afterEach(() => {
  Reflect.deleteProperty(document, 'fonts')
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('starts a new replay before xterm finishes loading and keeps subsequent bytes ordered', async () => {
  const wrapper = mount(Emulator)
  const bytes = new Uint8Array([97])
  wrapper.vm.write('old replay')
  wrapper.vm.reset()
  wrapper.vm.write(bytes)
  wrapper.vm.write('live')
  await vi.waitFor(() => expect(screen.open).toHaveBeenCalledOnce())
  expect(screen.write.mock.calls).toEqual([[bytes], ['live']])
  wrapper.vm.reset()
  expect(screen.reset).toHaveBeenCalledOnce()
  wrapper.unmount()
  await vi.waitFor(() => expect(screen.dispose).toHaveBeenCalledOnce())
})

it('releases the observer, queued paint and event subscriptions when the pane closes', async () => {
  const disconnect = vi.spyOn(ResizeObserver.prototype, 'disconnect')
  vi.stubGlobal('requestAnimationFrame', () => 17)
  const cancel = vi.fn()
  vi.stubGlobal('cancelAnimationFrame', cancel)
  const wrapper = mount(Emulator)
  await vi.waitFor(() => expect(screen.open).toHaveBeenCalledOnce())
  wrapper.unmount()
  expect(disconnect).toHaveBeenCalledOnce()
  expect(cancel).toHaveBeenCalledWith(17)
  for (const subscribe of [screen.onData, screen.onResize, screen.onTitleChange]) {
    expect(subscribe.mock.results[0]!.value.dispose).toHaveBeenCalledOnce()
  }
  await vi.waitFor(() => expect(screen.dispose).toHaveBeenCalledOnce())
})

it('does not create a renderer after the pane closes during font loading', async () => {
  const pending = Promise.withResolvers<FontFace[]>()
  vi.mocked(document.fonts.load).mockReturnValue(pending.promise)
  const wrapper = mount(Emulator)
  await vi.waitFor(() => expect(document.fonts.load).toHaveBeenCalled())
  wrapper.unmount()
  pending.resolve([])
  await vi.dynamicImportSettled()
  expect(screen.open).not.toHaveBeenCalled()
})
