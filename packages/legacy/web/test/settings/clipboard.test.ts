// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { ServerBrandingSchema, type ServerBranding } from '~/gen/harness/auth/v1/directory_pb'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, effectScope, onMounted, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Secret from '~/components/settings/Secret.vue'
import { useAboutActions } from '~/composables/settings/useAboutActions'
import About from '~/components/settings/about/Frame.vue'
import { serverUpgradeCommands } from '~/lib/releases'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'

const branding = reactive<{ identity?: ServerBranding }>({})
vi.mock('~/stores/branding.store', () => ({ useBrandingStore: () => branding }))
const connection = reactive({ version: 1 })
const sessionStore = vi.hoisted(() => vi.fn())
vi.mock('~/stores/session.store', () => ({ useSessionStore: sessionStore }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))

const openWithDefaultApp = vi.hoisted(() => vi.fn())
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false, openExternal: vi.fn(), openWithDefaultApp }))
vi.mock('~/lib/releases', async importOriginal => ({
  ...await importOriginal<typeof import('~/lib/releases')>(),
  latestReleaseTag: async () => 'v2.0.0'
}))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mountAbout(isAdmin = async () => true, role = 'user') {
  branding.identity = undefined
  connection.version = 1
  sessionStore.mockReturnValue(reactive({ models: [], serverVersion: '1.0.0', account: { role, server: 'https://first.example:8443/' } }))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const add = vi.fn()
  const writeText = vi.fn()
  const dependencies = {
    computed, onMounted, ref, watch, tt,
    navigator: { clipboard: { writeText } },
    useToast: () => ({ add }),
    useUsersStore: () => ({ connected: true, isAdmin }),
    useSessionStore: sessionStore,
    useDeviceStore: () => ({ getDiagnostics: async () => ({ text: 'local report' }) }),
    useRuntimeConfig: () => ({ public: { version: '1.0.0' } }),
    useAppUpdate: () => ({ check: vi.fn(), current: ref('1.0.0') })
  }
  for (const [name, value] of Object.entries(dependencies)) vi.stubGlobal(name, value)
  const wrapper = mount(About, {
    global: {
      mocks: { tt },
      components: { UiButton },
      stubs: { AppMascot: true, UiWordmark: true, AppBuild: true, MarkdownBlock: true, SettingsAboutDoctor: true, UiIcon: true }
    }
  })
  return { wrapper, writeText, add }
}

it('ignores an old admin result and reads the current connection before offering upgrade commands', async () => {
  const previous = Promise.withResolvers<boolean>()
  const check = vi.fn().mockReturnValueOnce(previous.promise).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const { wrapper } = mountAbout(check)
  await flushPromises()
  expect(wrapper.text()).toContain('first.example:8443')
  branding.identity = create(ServerBrandingSchema, { name: 'Studio' })
  await flushPromises()
  expect(wrapper.text()).toContain('Studio')
  expect(wrapper.text()).not.toContain('first.example:8443')
  connection.version++
  await flushPromises()
  previous.resolve(true)
  await flushPromises()
  expect(wrapper.text()).not.toContain('Copy commands')
  expect(wrapper.text()).toContain('Your server\'s admin updates it.')
  connection.version++
  await flushPromises()
  expect(wrapper.text()).toContain('Copy commands')
  expect(check).toHaveBeenCalledTimes(3)
  wrapper.unmount()
})

it('uses the current shell role when the server cannot answer the admin check', async () => {
  const check = vi.fn().mockRejectedValue(new Error('not supported'))
  const { wrapper } = mountAbout(check, 'admin')
  await flushPromises()
  expect(wrapper.text()).toContain('Copy commands')
  sessionStore().account.role = 'user'
  await flushPromises()
  expect(wrapper.text()).not.toContain('Copy commands')
  expect(check).toHaveBeenCalledTimes(2)
  wrapper.unmount()
})

it('only confirms successful copies and keeps clipboard errors out of diagnostics', async () => {
  const { wrapper, writeText, add } = mountAbout()
  await flushPromises()
  const commands = wrapper.findAll('button').find(button => button.text() === 'Copy commands')!
  const report = wrapper.findAll('button').find(button => button.text() === 'Copy diagnostics')!
  await commands.trigger('click')
  await flushPromises()
  expect(writeText).toHaveBeenCalledWith(serverUpgradeCommands('v2.0.0'))
  expect(commands.text()).toBe('Copied')
  await report.trigger('click')
  await flushPromises()
  expect(writeText).toHaveBeenLastCalledWith('local report')
  expect(report.text()).toBe('Copied')

  writeText.mockRejectedValueOnce(new Error('local report'))
  await report.trigger('click')
  await flushPromises()
  expect(report.text()).toBe('Copy diagnostics')
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
  expect(wrapper.text()).not.toContain('local report')
  expect(commands.text()).toBe('Copied')
  await vi.advanceTimersByTimeAsync(1500)
  expect(commands.text()).toBe('Copy commands')
  wrapper.unmount()
})

it('copies the current one-time value and leaves clearing it to its owner', async () => {
  const writeText = vi.fn()
  const add = vi.fn()
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  vi.stubGlobal('useToast', () => ({ add }))
  const wrapper = mount(Secret, {
    props: { value: 'first', title: 'New token' },
    global: { mocks: { tt }, components: { UiButton } }
  })
  const [copy, done] = wrapper.findAll('button')
  await copy!.trigger('click')
  expect(writeText).toHaveBeenCalledWith('first')
  expect(add).not.toHaveBeenCalled()
  await wrapper.setProps({ value: 'second', copiedLabel: 'Copied' })
  await copy!.trigger('click')
  await flushPromises()
  expect(writeText).toHaveBeenLastCalledWith('second')
  expect(add).toHaveBeenCalledWith({ title: 'Copied' })
  expect(wrapper.emitted('done')).toBeUndefined()
  await done!.trigger('click')
  expect(wrapper.emitted('done')).toEqual([[]])
  wrapper.unmount()
})

it('opens the latest diagnostics directory on retry without copying the report', async () => {
  const getDiagnostics = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ logsDir: '/logs', text: 'local report' })
  const writeText = vi.fn()
  vi.stubGlobal('useDeviceStore', () => ({ getDiagnostics }))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const scope = effectScope()
  const about = scope.run(useAboutActions)!
  await about.diagnostics('logs')
  expect(about.diagError.value).toBe('Offline')
  expect(openWithDefaultApp).not.toHaveBeenCalled()
  await about.diagnostics('logs')
  expect(openWithDefaultApp).toHaveBeenCalledWith('/logs')
  expect(writeText).not.toHaveBeenCalled()
  expect(about.diagError.value).toBe('')
  scope.stop()
})
