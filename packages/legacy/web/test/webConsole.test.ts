// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import WebConsole from '~/components/web/Console.vue'
import { computed, ref, watch } from 'vue'
import { tt } from '~~/modules/locales/runtime'

const connectWeb = vi.fn()
const load = vi.fn()
const request = vi.fn<typeof fetch>()

function openConsole() {
  return mount(WebConsole, {
    global: {
      mocks: { tt },
      stubs: {
        WebWorkspace: { props: ['session'], template: '<main><slot />{{ session ? "Remote " + session : "Server chat" }}</main>' },
        UiAvatar: true, UiIcon: true,
        UiMenu: { template: '<div><slot name="trigger" /><slot /></div>' },
        UiMenuItem: { template: '<button class="logout"><slot /></button>' },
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
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('useAccountStore', () => ({ profile: { username: 'Alice' }, load: vi.fn() }))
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
  expect(wrapper.text()).toContain('Alice')
  expect(wrapper.text()).not.toContain('admin@example.org')
  expect(wrapper.text()).toContain('Server chat')
  expect(wrapper.find('nav').exists()).toBe(false)
  request.mockResolvedValueOnce(Response.json({ success: true }))
  await wrapper.get('.logout').trigger('click')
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

it.each([401, 200])('opens sign-in directly for a guest (%i)', async (status) => {
  request.mockResolvedValueOnce(Response.json(null, { status }))
  const wrapper = openConsole()
  await flushPromises()
  expect(window.location.pathname + window.location.search).toBe('/device?return=/')
  expect(wrapper.find('form, a, button').exists()).toBe(false)
  expect(connectWeb).not.toHaveBeenCalled()
})

it('retries a failed identity check without a redirect loop', async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ user: { email: 'user@example.org' } }))
  const wrapper = openConsole()
  await flushPromises()
  expect(window.location.pathname).toBe('/console')
  await wrapper.get('[role="alert"] button').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('Server chat')
  expect(wrapper.text()).not.toContain('Connect a client')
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
  const button = wrapper.get('.logout')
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

it('opens a linked remote session after authentication', async () => {
  window.history.replaceState({}, '', '/?session=abc')
  request.mockResolvedValueOnce(Response.json({ user: { email: 'user@example.org' } }))
  const wrapper = openConsole()
  await flushPromises()
  expect(wrapper.text()).toContain('Remote abc')
})

it('keeps the linked session across the sign-in redirect in this tab', async () => {
  window.history.replaceState({}, '', '/?session=abc')
  request.mockResolvedValueOnce(new Response(null, { status: 401 }))
  const guest = openConsole()
  await flushPromises()
  expect(window.location.pathname + window.location.search).toBe('/device?return=/')
  guest.unmount()
  window.history.replaceState({}, '', '/')
  request.mockResolvedValueOnce(Response.json({ user: { email: 'user@example.org' } }))
  const signedIn = openConsole()
  await flushPromises()
  expect(signedIn.text()).toContain('Remote abc')
})
