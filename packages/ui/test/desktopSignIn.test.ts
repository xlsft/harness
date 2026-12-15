// @vitest-environment happy-dom
// XH-36: the sign-in spinner always ends: a login error event or a failure passed in later both show the
// reason and free the form for an explicit retry.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openExternal } from '~~/modules/platform/desktop'
import AppExternalLink from '~~/modules/platform/components/AppExternalLink.vue'
import DesktopSignIn from '~/components/desktop/SignIn.vue'
import { tt } from '~~/modules/locales/runtime'

let onLoginEvent: ((e: unknown) => void) | undefined
const login = vi.fn(async (_server: string, cb: (e: unknown) => void) => {
  onLoginEvent = cb
  return () => {
    onLoginEvent = undefined
  }
})

vi.mock('~~/modules/platform/desktop', () => ({
  login: (server: string, cb: (e: unknown) => void) => login(server, cb),
  cancelLogin: vi.fn(async () => {}),
  machineConfig: vi.fn(async () => ({ serverUrl: '', disableUpdates: false, updateMirrorUrl: '' })),
  openExternal: vi.fn()
}))

let wrapper: VueWrapper | undefined

beforeEach(() => {
  onLoginEvent = undefined
  login.mockClear()
  for (const [name, fn] of Object.entries({ ref, computed, watch, onMounted, onBeforeUnmount })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

function mountSignIn(props: { error?: string } = {}) {
  wrapper = mount(DesktopSignIn, {
    props,
    global: { components: { AppExternalLink }, stubs: { UiWordmark: true, UiIcon: true }, mocks: { tt } }
  })
  return wrapper
}

describe('desktop sign-in', () => {
  it('ends the spinner with the reason when the login process reports an error', async () => {
    const form = mountSignIn()
    await flushPromises()
    await form.get('form').trigger('submit')
    await flushPromises()
    expect(form.text()).toContain('Connecting…')
    onLoginEvent!({ event: 'error', message: 'login failed: connection refused' })
    await flushPromises()
    expect(form.text()).not.toContain('Connecting…')
    expect(form.text()).toContain('login failed: connection refused')
    // The retry is the user's: the form submits again.
    await form.get('form').trigger('submit')
    await flushPromises()
    expect(login).toHaveBeenCalledTimes(2)
    expect(form.text()).toContain('Connecting…')
  })

  it('shows a failure that arrives later as a prop and drops the spinner it interrupted', async () => {
    const form = mountSignIn()
    await flushPromises()
    await form.get('form').trigger('submit')
    await flushPromises()
    expect(form.text()).toContain('Connecting…')
    await form.setProps({ error: 'the sidecar did not start' })
    expect(form.text()).not.toContain('Connecting…')
    expect(form.text()).toContain('the sidecar did not start')
  })

  it('leaves the code screen when a later failure arrives', async () => {
    const form = mountSignIn()
    await flushPromises()
    await form.get('form').trigger('submit')
    await flushPromises()
    onLoginEvent!({ event: 'code', verification_uri: 'https://server/verify', user_code: 'ABCD-1234' })
    await flushPromises()
    expect(form.text()).toContain('ABCD-1234')
    await form.findAll('button').find(button => button.text() === 'Open the page again')!.trigger('click')
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://server/verify')
    expect(login).toHaveBeenCalledOnce()
    await form.setProps({ error: 'the sidecar did not start' })
    expect(form.text()).not.toContain('ABCD-1234')
    expect(form.text()).toContain('the sidecar did not start')
  })
})
