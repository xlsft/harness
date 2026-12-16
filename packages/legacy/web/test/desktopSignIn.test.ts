// @vitest-environment happy-dom
// XH-36: the sign-in spinner always ends: a login error event or a failure passed in later both show the
// reason and free the form for an explicit retry.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signInServer, takeAutoSignIn } from '~/lib/account/recent'
import { cancelLogin, login, machineConfig, openExternal, type MachineConfig } from '~~/modules/platform/desktop'
import AppExternalLink from '~~/modules/platform/components/AppExternalLink.vue'
import DesktopSignIn from '~/components/desktop/SignIn.vue'
import { tt } from '~~/modules/locales/runtime'

vi.mock('~~/modules/platform/desktop', () => ({
  login: vi.fn(),
  cancelLogin: vi.fn(),
  machineConfig: vi.fn(),
  openExternal: vi.fn()
}))

const machine = { serverUrl: '', disableUpdates: false, updateMirrorUrl: '' }
const code = { event: 'code', verification_uri: 'https://server/verify', user_code: 'ABCD-1234' } as const
const success = { event: 'signed_in', server: 'https://server', email: 'user@example.org' } as const

let wrapper: VueWrapper | undefined

beforeEach(() => {
  vi.mocked(login).mockResolvedValue(vi.fn())
  vi.mocked(machineConfig).mockResolvedValue(machine)
  vi.mocked(cancelLogin).mockResolvedValue(null)
  vi.stubGlobal('tt', tt)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  localStorage.clear()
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
    vi.mocked(login).mock.calls[0]![1]({ event: 'error', message: 'login failed: connection refused' })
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
    vi.mocked(login).mock.calls[0]![1](code)
    await flushPromises()
    expect(form.text()).toContain('ABCD-1234')
    await form.findAll('button').find(button => button.text() === 'Open the page again')!.trigger('click')
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://server/verify')
    expect(login).toHaveBeenCalledOnce()
    await form.setProps({ error: 'the sidecar did not start' })
    expect(form.text()).not.toContain('ABCD-1234')
    expect(form.text()).toContain('the sidecar did not start')
  })

  it('releases a listener returned after unmount and ignores its callbacks', async () => {
    const listening = Promise.withResolvers<() => void>()
    vi.mocked(login).mockReturnValueOnce(listening.promise)
    const form = mountSignIn()
    await flushPromises()
    await form.get('form').trigger('submit')
    const receive = vi.mocked(login).mock.calls[0]![1]
    form.unmount()
    wrapper = undefined
    const stop = vi.fn()
    listening.resolve(stop)
    await flushPromises()
    receive(success)
    expect(stop).toHaveBeenCalledOnce()
    expect(form.emitted('signedIn')).toBeUndefined()
  })

  it('ignores callbacks and late handles from a failed attempt during retry', async () => {
    const first = Promise.withResolvers<() => void>()
    const stop = vi.fn()
    const stopRetry = vi.fn()
    vi.mocked(login).mockReturnValueOnce(first.promise).mockResolvedValueOnce(stopRetry)
    const form = mountSignIn()
    await flushPromises()
    await form.get('form').trigger('submit')
    const old = vi.mocked(login).mock.calls[0]![1]
    old({ event: 'error', message: 'Retry' })
    await flushPromises()
    await form.get('form').trigger('submit')
    first.resolve(stop)
    await flushPromises()
    old(success)
    expect(stop).toHaveBeenCalledOnce()
    expect(stopRetry).not.toHaveBeenCalled()
    expect(form.emitted('signedIn')).toBeUndefined()
    const current = vi.mocked(login).mock.calls[1]![1]
    current(success)
    current(success)
    expect(form.emitted('signedIn')).toEqual([[]])
    expect(stopRetry).toHaveBeenCalledOnce()
  })

  it('detaches immediately on cancel and allows a retry after a shell failure', async () => {
    const cancelling = Promise.withResolvers<null>()
    const stop = vi.fn()
    vi.mocked(cancelLogin).mockReturnValueOnce(cancelling.promise)
    vi.mocked(login).mockResolvedValueOnce(stop)
    const form = mountSignIn()
    await flushPromises()
    await form.get('form').trigger('submit')
    const receive = vi.mocked(login).mock.calls[0]![1]
    receive(code)
    await flushPromises()
    const cancel = form.findAll('button').find(button => button.text() === 'Cancel')!
    await Promise.all([cancel.trigger('click'), cancel.trigger('click')])
    expect(cancelLogin).toHaveBeenCalledOnce()
    expect(stop).toHaveBeenCalledOnce()
    receive(success)
    expect(form.emitted('signedIn')).toBeUndefined()
    cancelling.reject(new Error('[unavailable] Shell disconnected'))
    await flushPromises()
    expect(form.text()).toContain('Shell disconnected')
    expect(form.text()).not.toContain(code.user_code)
    await form.get('form').trigger('submit')
    expect(login).toHaveBeenCalledTimes(2)
  })

  it('uses the managed server for the one-time account switch', async () => {
    vi.mocked(machineConfig).mockResolvedValueOnce({ ...machine, serverUrl: 'https://managed.test/' })
    signInServer.remember('other.test', { autoSignIn: true })
    const form = mountSignIn()
    await flushPromises()
    expect(form.get('input').attributes('readonly')).toBeDefined()
    expect(login).toHaveBeenCalledExactlyOnceWith('https://managed.test', expect.any(Function))
    expect(takeAutoSignIn()).toBe(false)
  })

  it('leaves the account switch for the next form if machine settings arrive after unmount', async () => {
    const config = Promise.withResolvers<MachineConfig>()
    vi.mocked(machineConfig).mockReturnValueOnce(config.promise)
    signInServer.remember('other.test', { autoSignIn: true })
    mountSignIn().unmount()
    wrapper = undefined
    config.resolve(machine)
    await flushPromises()
    expect(login).not.toHaveBeenCalled()
    expect(takeAutoSignIn()).toBe(true)
  })
})
