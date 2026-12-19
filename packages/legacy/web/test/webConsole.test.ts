// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import WebConsole from '~/components/web/Console.vue'
import { tt } from '~~/modules/locales/runtime'
import { AGENT_URL_STORAGE_KEY } from '~~/modules/platform/endpoint'
import { AGENT_TOKEN_STORAGE_KEY } from '~~/modules/rpc/runtime/token'
import UiInput from '../modules/ui/components/form/input/Input.vue'

const connectWeb = vi.fn()
const load = vi.fn()
const request = vi.fn<typeof fetch>()

function openConsole() {
  return mount(WebConsole, {
    global: {
      mocks: { tt },
      components: { UiInput },
      stubs: {
        UiWordmark: true,
        UiIcon: true,
        UiLoader: { template: '<progress />' },
        UiButton: { template: '<button><slot /></button>' },
        SettingsPage: { props: { serverOnly: Boolean }, template: '<div v-if="serverOnly">Server settings</div>' }
      }
    }
  })
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  window.history.replaceState({}, '', '/console')
  vi.stubGlobal('useSessionStore', () => ({ connectWeb }))
  vi.stubGlobal('useAccess', () => ({ load }))
  vi.stubGlobal('fetch', request)
})
afterEach(() => {
  window.sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('loads permissions on the authenticated origin before showing server settings', async () => {
  const permissions = Promise.withResolvers<undefined>()
  load.mockReturnValueOnce(permissions.promise)
  request.mockResolvedValueOnce(Response.json({ user: { email: 'admin@example.org' } }))
  const wrapper = openConsole()
  await flushPromises()
  expect(request).toHaveBeenCalledWith('/api/auth/get-session', expect.objectContaining({ headers: { accept: 'application/json' } }))
  expect(connectWeb).toHaveBeenCalledExactlyOnceWith(window.location.origin)
  expect(load).toHaveBeenCalledExactlyOnceWith(true)
  expect(wrapper.find('progress').exists()).toBe(true)
  expect(wrapper.text()).not.toContain('Server settings')
  permissions.resolve(undefined)
  await flushPromises()
  expect(wrapper.text()).toContain('admin@example.org')
  expect(wrapper.text()).toContain('Server settings')
  request.mockResolvedValueOnce(Response.json({ success: true }))
  await wrapper.get('header button').trigger('click')
  await flushPromises()
  expect(request).toHaveBeenLastCalledWith('/api/auth/sign-out', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
  })
  expect(window.location.pathname).toBe('/')
})

it('sends a pending verification to the sign-in page without connecting', async () => {
  request.mockResolvedValueOnce(Response.json({ user: { email: 'admin@example.org' }, session: { mfaPending: true } }))
  openConsole()
  await flushPromises()
  expect(window.location.pathname + window.location.search).toBe('/device?return=/')
  expect(connectWeb).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
})

it('offers tab-local client setup when no session is available', async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 401 }))
  const wrapper = openConsole()
  await flushPromises()
  expect(wrapper.get('a').attributes('href')).toBe('/device?return=/')
  expect(wrapper.text()).not.toContain('Server settings')
  const address = wrapper.get('input:not([type=password])')
  expect(address.element).toMatchObject({ required: true, autocomplete: 'off' })
  expect(wrapper.get('input[type=password]').element).toMatchObject({ required: true, autocomplete: 'off' })
  await address.setValue('http://')
  expect(wrapper.get('code').text()).toContain('127.0.0.1:7801')
  await address.setValue(' http://localhost:7890/ ')
  await wrapper.get('input[type=password]').setValue(' local-token ')
  expect(wrapper.get('code').text()).toBe(`harness-client serve --listen 127.0.0.1:7890 --cors-origin ${window.location.origin}`)
  await wrapper.get('form').trigger('submit')
  expect(window.sessionStorage.getItem(AGENT_URL_STORAGE_KEY)).toBe('http://localhost:7890')
  expect(window.sessionStorage.getItem(AGENT_TOKEN_STORAGE_KEY)).toBe('local-token')
  expect(window.location.pathname).toBe('/')
})

it('aborts a pending session read when the console closes', async () => {
  const pending = Promise.withResolvers<Response>()
  request.mockReturnValueOnce(pending.promise)
  const wrapper = openConsole()
  const signal = request.mock.calls[0]?.[1]?.signal
  wrapper.unmount()
  expect(signal?.aborted).toBe(true)
  pending.resolve(Response.json({ user: { email: 'admin@example.org' }, session: { mfaPending: true } }))
  await flushPromises()
  expect(window.location.pathname).toBe('/console')
  expect(connectWeb).not.toHaveBeenCalled()
})

it('stays on the console after HTTP and network failures and allows another sign-out attempt', async () => {
  request.mockResolvedValueOnce(Response.json({ user: { email: 'admin@example.org' } }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ success: true }))
  const wrapper = openConsole()
  await flushPromises()
  const button = wrapper.get('header button')
  for (const message of ['Could not sign out', 'offline']) {
    await button.trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain(message)
    expect(window.location.pathname).toBe('/console')
    expect(button.text()).toContain('Retry')
  }
  await button.trigger('click')
  await flushPromises()
  expect(window.location.pathname).toBe('/')
})
