// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import Reconnect from '~/components/app/Reconnect.vue'
import { tt } from '~~/modules/locales/runtime'

const disconnect = vi.hoisted(() => vi.fn())
vi.mock('~/composables/account/useAccountSession', () => ({ useAccountSession: () => ({ desktop: true, disconnect }) }))

it('stays above dialogs until recovery and releases blocked actions afterwards', async () => {
  let report: (lost: boolean) => void = () => undefined
  vi.stubGlobal('useConnectionStore', () => ({ monitorServer: (listener: typeof report) => {
    report = listener
  } }))
  const wrapper = mount(Reconnect, { global: { mocks: { tt }, stubs: { AppMascot: true, UiLoader: true, UiButton: { template: '<button><slot /></button>' } } } })
  try {
    const panel = document.querySelector('dialog')!
    expect(panel.open).toBe(false)
    report(true)
    await flushPromises()
    expect(panel.open).toBe(true)
    expect(panel.dispatchEvent(new Event('cancel', { cancelable: true }))).toBe(false)
    expect(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))).toBe(false)
    expect(window.dispatchEvent(new MouseEvent('click', { cancelable: true }))).toBe(false)
    expect(panel.open).toBe(true)
    const click = (label: string) => Array.from(panel.querySelectorAll('button')).find(button => button.textContent?.trim() === label)!.click()
    click('Disconnect from server')
    await flushPromises()
    expect(disconnect).not.toHaveBeenCalled()
    click('Cancel')
    await flushPromises()
    expect(panel.open).toBe(true)
    click('Disconnect from server')
    await flushPromises()
    disconnect.mockRejectedValueOnce(new Error('failed'))
    click('Disconnect')
    await flushPromises()
    expect(disconnect).toHaveBeenCalledOnce()
    expect(panel.querySelector('[role="alert"]')?.textContent).toContain('failed')
    report(false)
    await flushPromises()
    expect(panel.open).toBe(false)
    expect(window.dispatchEvent(new MouseEvent('click', { cancelable: true }))).toBe(true)
  } finally {
    wrapper.unmount()
    vi.unstubAllGlobals()
  }
})
