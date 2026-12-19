// @vitest-environment happy-dom
import { Code, ConnectError } from '@connectrpc/connect'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, markRaw, onMounted, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Tuning from '~/components/settings/models/Tuning.vue'
import Frame from '~/components/settings/sessions/Frame.vue'
import Sandbox from '~/components/settings/sessions/Sandbox.vue'
import type { AutoMemoryProject } from '~/lib/library/types'
import Memory from '~/components/settings/sessions/Memory.vue'
import Modes from '~/components/settings/sessions/Modes.vue'
import Hooks from '~/components/settings/sessions/Hooks.vue'
import { useRecoveryStore } from '~/stores/recovery.store'
import { useMemoryStore } from '~/stores/memory.store'
import { useUsersStore } from '~/stores/users.store'
import { DONT_ASK_MODE, fitMode, MODE_ORDER, MODES } from '~/utils/composer'
import { useDeviceStore } from '~/stores/device.store'
import { usePreferencesStore } from '~/stores/preferences.store'
import type { PermissionModeName } from '~/lib/session/types'
import { createSessionState } from '~/lib/session/reducer'
import { useConnectionStore } from '~/stores/connection.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/test/fixtures/transport'
import UiButton from '../../modules/ui/components/element/button/Button.vue'
import UiNotice from '../../modules/ui/components/feedback/notice/Notice.vue'
import UiInput from '../../modules/ui/components/form/input/Input.vue'
import UiTextarea from '../../modules/ui/components/form/textarea/Textarea.vue'
import UiToggle from '../../modules/ui/components/form/toggle/Toggle.vue'
import UiSettingsRow from '../../modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiSettingsSection from '../../modules/ui/components/layout/settings-section/SettingsSection.vue'
import UiSettingsToggle from '../../modules/ui/components/layout/settings-toggle/SettingsToggle.vue'

const components = { UiSettingsSection, UiSettingsRow, UiSettingsToggle, UiTextarea }
let wrapper: VueWrapper | undefined

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().transport = markRaw(new MockTransport({ tick: 0 }))
  for (const [name, fn] of Object.entries({ ref, computed, onMounted, useDeviceStore, usePreferencesStore, useSessionStore, tt })) vi.stubGlobal(name, fn)
})

afterEach(() => {
  wrapper?.unmount()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('routes browser and device switches to their own settings', async () => {
  const save = vi.fn()
  vi.stubGlobal('useSessionDefaults', () => ({ prefs: ref({}), save }))
  const session = useSessionStore()
  const update = vi.spyOn(session, 'updateDeviceSettings').mockResolvedValue(undefined)
  const notifications = session.deviceSettings.notifications
  wrapper = mount(Frame, {
    global: {
      components, mocks: { tt },
      stubs: {
        SettingsPolicyNotice: true, SettingsSessionsModes: true, SettingsSessionsCompaction: true,
        SettingsSessionsTools: true, SettingsSessionsPullRequests: true, SettingsSessionsAgents: true
      }
    }
  })
  expect(wrapper.find('section[aria-label="Set by your administrator"]').exists()).toBe(false)
  const defaults = wrapper.get('section[aria-label="New sessions"]')
  await defaults.get('[aria-label="Worktree by default"]').trigger('click')
  expect(save).toHaveBeenCalledWith('worktree', true)
  expect(update).not.toHaveBeenCalled()
  await defaults.get('[aria-label="Notifications"]').trigger('click')
  expect(update).toHaveBeenCalledWith({ notifications: !notifications })
  expect(save).toHaveBeenCalledTimes(1)
})

it('keeps hook details and refreshes device trust in the matching row', async () => {
  wrapper = mount(Hooks, {
    global: {
      components, mocks: { tt },
      stubs: { UiNotice: true, UiButton: { template: '<button><slot /></button>' } }
    }
  })
  await flushPromises()
  const rows = wrapper.findAll('ul > li')
  expect(rows[0]!.text()).toContain('PostToolUse · Edit|Write')
  expect(rows[0]!.get('code').text()).toBe('pnpm lint --fix')
  expect(rows[1]!.text()).toContain('Not trusted here')
  await rows[1]!.get('button').trigger('click')
  await flushPromises()
  expect(rows[1]!.text()).toContain('Runs')
  expect(rows[1]!.find('button').exists()).toBe(false)
  expect(rows[2]!.text()).toContain('Does not run')
})

it('retires pending trust actions without refreshing hooks on the new machine', async () => {
  const device = useDeviceStore()
  const pending = Promise.withResolvers<undefined>()
  vi.spyOn(device, 'setHooksTrust').mockReturnValueOnce(pending.promise)
  const read = vi.spyOn(device, 'listHooks')
  wrapper = mount(Hooks, {
    global: { components, mocks: { tt }, stubs: { UiNotice: true, UiButton: { template: '<button><slot /></button>' } } }
  })
  await flushPromises()
  await wrapper.get('[data-hook-row] button').trigger('click')
  expect(wrapper.get('[data-hook-row] button').attributes('disabled')).toBeDefined()
  useSessionStore().transport = markRaw(new MockTransport())
  await flushPromises()
  expect(wrapper.get('[data-hook-row] button').attributes('disabled')).toBeUndefined()
  pending.resolve(undefined)
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(2)
})

it('locks matching hook hashes through refresh and ignores an older trust snapshot', async () => {
  const device = useDeviceStore()
  const hook = (await device.listHooks({}))[1]!
  const second = { ...hook, trustHash: 'sha256:second' }
  const stale = Promise.withResolvers<typeof hook[]>()
  vi.spyOn(device, 'listHooks')
    .mockResolvedValueOnce([hook, { ...hook, event: 'PreToolUse' }, second])
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce([])
  const trust = vi.spyOn(device, 'setHooksTrust').mockResolvedValue(undefined)
  wrapper = mount(Hooks, {
    global: { components, mocks: { tt }, stubs: { UiNotice: true, UiButton: { template: '<button><slot /></button>' } } }
  })
  await flushPromises()
  const buttons = wrapper.findAll('[data-hook-row] button')
  await buttons[0]!.trigger('click')
  await flushPromises()
  expect(buttons[1]!.attributes('disabled')).toBeDefined()
  await buttons[2]!.trigger('click')
  expect(buttons[0]!.attributes('disabled')).toBeDefined()
  await flushPromises()
  expect(trust.mock.calls).toEqual([[hook.trustHash, true], [second.trustHash, true]])
  stale.resolve([second])
  await flushPromises()
  expect(wrapper.text()).toContain('No hooks are configured.')
})

it('keeps policy-controlled sandbox switches locked while saving an independent switch', async () => {
  const device = useDeviceStore()
  const status = await device.getSandboxStatus()
  vi.spyOn(device, 'getSandboxStatus').mockResolvedValue({ ...status, requiredByPolicy: true, outsideRefusedByPolicy: true })
  wrapper = mount(Sandbox, { global: { components, mocks: { tt }, stubs: { UiNotice: true } } })
  await flushPromises()
  expect(wrapper.get('[aria-label="Run commands in the sandbox"]').attributes('disabled')).toBeDefined()
  expect(wrapper.get('[aria-label="Run outside the sandbox without a special prompt"]').attributes('disabled')).toBeDefined()
  expect(wrapper.text()).toContain('Required by your administrator.')
  await wrapper.get('[aria-label="Allow localhost"]').trigger('click')
  await flushPromises()
  expect((await usePreferencesStore().read()).sandbox.allowLocalhost).toBe(false)
})

it('preserves the whole sandbox and restores both editors after a rejected update', async () => {
  const preferences = usePreferencesStore()
  const { sandbox } = await preferences.read()
  const deferred = Promise.withResolvers<never>()
  const update = vi.spyOn(preferences, 'update').mockReturnValueOnce(deferred.promise)
  wrapper = mount(Sandbox, { global: { components, mocks: { tt }, stubs: { UiNotice: true } } })
  await flushPromises()
  const hosts = wrapper.get<HTMLTextAreaElement>('#sandbox-hosts')
  const paths = wrapper.get<HTMLTextAreaElement>('#sandbox-write-paths')
  await hosts.setValue('  example.org \n\n example.test ')
  expect(update).toHaveBeenCalledExactlyOnceWith({ sandbox: { ...sandbox, allowedHosts: ['example.org', 'example.test'] } })
  expect(paths.element.disabled).toBe(true)
  deferred.reject(new Error('refused'))
  await flushPromises()
  expect(hosts.element.value).toBe(sandbox.allowedHosts.join('\n'))
  expect(paths.element.disabled).toBe(false)
})

it('retires sandbox restrictions from the previous machine after reconnecting', async () => {
  const device = useDeviceStore()
  const status = await device.getSandboxStatus()
  const delayed = Promise.withResolvers<typeof status>()
  vi.spyOn(device, 'getSandboxStatus').mockReturnValueOnce(delayed.promise)
  wrapper = mount(Sandbox, { global: { components, mocks: { tt }, stubs: { UiNotice: true } } })
  await flushPromises()
  const control = wrapper.get<HTMLButtonElement>('[aria-label="Run commands in the sandbox"]')
  expect(control.element.disabled).toBe(true)
  useSessionStore().transport = markRaw(new MockTransport())
  await flushPromises()
  delayed.resolve({ ...status, requiredByPolicy: true })
  await flushPromises()
  expect(control.element.disabled).toBe(false)
})

function mountTuning() {
  return mount(Tuning, {
    props: { providers: [] },
    global: {
      mocks: { tt },
      components: { UiNotice, UiButton },
      stubs: {
        UiIconButton: true, UiIcon: true, SettingsModelsSlots: { template: '<div><slot /></div>' }, SettingsModelsPicker: true,
        UiSettingsRow: { template: '<div><slot /></div>' },
        UiMenu: { template: '<div><slot name="trigger" /><slot /></div>' },
        UiMenuItem: { template: '<button><slot /></button>' }
      }
    }
  })
}

it('shows a failed initial tuning read and retries before offering editable fields', async () => {
  const preferences = usePreferencesStore()
  const read = vi.spyOn(preferences, 'read').mockRejectedValueOnce(new Error('[unavailable] Try later'))
  const write = vi.spyOn(preferences, 'update')
  wrapper = mountTuning()
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toContain('Try later')
  expect(wrapper.find('[aria-label="Speed"]').exists()).toBe(false)
  await wrapper.get('[role="alert"] button').trigger('click')
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(2)
  expect(write).not.toHaveBeenCalled()
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  expect(wrapper.find('[aria-label="Speed"]').exists()).toBe(true)
})

it('sends tuning as one preference and locks the other choices until rollback', async () => {
  const preferences = usePreferencesStore()
  useSessionStore().models.push({ id: 'test', provider: 'demo', contextWindow: 0, price: '', cacheTtls: ['1h'] })
  const { modelTuning } = await preferences.read()
  const deferred = Promise.withResolvers<never>()
  const update = vi.spyOn(preferences, 'update').mockReturnValueOnce(deferred.promise)
  wrapper = mountTuning()
  await flushPromises()
  const ttl = wrapper.get('[aria-label="Prompt cache lifetime"]')
  await ttl.trigger('click')
  await wrapper.findAll('button').find(item => item.text() === '1 hour')!.trigger('click')
  expect(update).toHaveBeenCalledExactlyOnceWith({ modelTuning: { ...modelTuning, cacheTtl: '1h' } })
  expect(wrapper.get<HTMLButtonElement>('[aria-label="Speed"]').element.disabled).toBe(true)
  deferred.reject(new Error('[invalid_argument] Unsupported'))
  await flushPromises()
  expect(ttl.text()).toBe('Provider default')
  expect(wrapper.get('[role="alert"]').text()).toBe('Unsupported')
  expect(wrapper.find('[role="alert"] button').exists()).toBe(false)
})

function mountMemory() {
  return mount(Memory, {
    global: { components: { ...components, UiButton, UiNotice, UiInput }, mocks: { tt }, stubs: { UiSelect: true, UiIconButton: true, UiIcon: true } }
  })
}

it('shows the optimistic memory switch and restores it on refusal without reloading notes', async () => {
  const request = Promise.withResolvers<never>()
  const update = vi.spyOn(usePreferencesStore(), 'update').mockReturnValueOnce(request.promise)
  const list = vi.spyOn(useMemoryStore(), 'listMemory')
  wrapper = mountMemory()
  await flushPromises()
  const toggle = wrapper.get('[aria-label="Auto memory"]')
  await toggle.trigger('click')
  expect(update).toHaveBeenCalledExactlyOnceWith({ autoMemoryEnabled: false })
  expect(toggle.attributes('aria-checked')).toBe('false')
  request.reject(new Error('[permission_denied] Refused'))
  await flushPromises()
  expect(toggle.attributes('aria-checked')).toBe('true')
  expect(wrapper.get('[role="alert"]').text()).toBe('Refused')
  expect(list).toHaveBeenCalledOnce()
})

it('refuses offline memory edits instead of reporting a successful write', () => {
  const memory = useMemoryStore()
  useSessionStore().transport = null
  expect(() => memory.saveMemory('project', 'note', 'draft')).toThrow('Not connected')
  expect(() => memory.deleteMemory('project', 'note')).toThrow('Not connected')
})

it('keeps a rejected note draft open and applies a confirmed deletion to its project', async () => {
  const remove = vi.spyOn(useMemoryStore(), 'deleteMemory')
  const view = mountMemory()
  wrapper = view
  await flushPromises()
  const click = (name: string) => view.findAll('button').find(item => item.text() === name)!.trigger('click')
  await click('New note')
  const name = view.get('[aria-label="Note name"]')
  await name.setValue('invalid/name')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('lowercase')
  await name.setValue('review')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.find('[role="alert"]').exists()).toBe(false)
  expect(view.find('form').exists()).toBe(false)
  await view.findAll('button').find(item => item.text().includes('review.md'))!.trigger('click')
  await click('Delete')
  expect(remove).not.toHaveBeenCalled()
  await click('Delete for good')
  await flushPromises()
  expect(remove).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'review.md')
  expect(view.text()).not.toContain('review.md')
})

it('serializes note submits and keeps a newer editor open when the previous save completes', async () => {
  const memory = useMemoryStore()
  const [project] = await memory.listMemory() ?? []
  const response = Promise.withResolvers<AutoMemoryProject>()
  const save = vi.spyOn(memory, 'saveMemory').mockReturnValueOnce(response.promise)
  const view = mountMemory()
  wrapper = view
  await flushPromises()
  const click = (name: string) => view.findAll('button').find(item => item.text().includes(name))!.trigger('click')
  await click('New note')
  await view.get('[aria-label="Note name"]').setValue('first')
  await view.get('[aria-label="Note"]').setValue('edited')
  await view.get('form').trigger('submit')
  await view.get('form').trigger('submit')
  expect(save).toHaveBeenCalledExactlyOnceWith(project!.projectKey, 'first', 'edited')
  expect(view.get('[type="submit"]').attributes('disabled')).toBeDefined()
  await click('release_process.md')
  await view.get('[aria-label="Note"]').setValue('second draft')
  await view.get('form').trigger('submit')
  expect(save).toHaveBeenCalledOnce()
  response.resolve({ ...project!, index: 'Updated index' })
  await flushPromises()
  expect(view.get('pre').text()).toBe('Updated index')
  expect(view.get('[type="submit"]').attributes('disabled')).toBeUndefined()
  expect(view.get<HTMLTextAreaElement>('[aria-label="Note"]').element.value).toBe('second draft')
})

it('ignores a delayed memory list after switching connections and does not report errors as empty lists', async () => {
  const old = Promise.withResolvers<AutoMemoryProject[]>()
  const list = vi.spyOn(useMemoryStore(), 'listMemory')
    .mockReturnValueOnce(old.promise)
    .mockRejectedValueOnce(new Error('[permission_denied] Refused'))
  wrapper = mountMemory()
  await flushPromises()
  useSessionStore().transport = markRaw(new MockTransport({ tick: 0 }))
  await flushPromises()
  expect(list).toHaveBeenCalledTimes(2)
  old.resolve([])
  await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toBe('Refused')
  expect(wrapper.text()).not.toContain('No notes yet.')
})

it('rolls back refused hook changes without refreshing the device list', async () => {
  const read = vi.spyOn(useDeviceStore(), 'listHooks')
  vi.spyOn(usePreferencesStore(), 'update').mockRejectedValueOnce(new Error('[invalid_argument] Refused'))
  wrapper = mount(Hooks, { global: { components: { ...components, UiButton, UiNotice }, mocks: { tt }, stubs: { UiIconButton: true } } })
  await flushPromises()
  const toggle = wrapper.get('[aria-label="Run hooks"]')
  await toggle.trigger('click')
  await flushPromises()
  expect(toggle.attributes('aria-checked')).toBe('true')
  expect(wrapper.get('[role="alert"]').text()).toBe('Refused')
  expect(read).toHaveBeenCalledOnce()
  await toggle.trigger('click')
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(2)
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  expect(toggle.attributes('aria-checked')).toBe('false')
  const update = vi.spyOn(usePreferencesStore(), 'update').mockClear()
  const recovery = useRecoveryStore()
  read.mockRejectedValueOnce(new Error('offline'))
  await toggle.trigger('click')
  await flushPromises()
  expect(toggle.attributes('aria-checked')).toBe('true')
  expect(recovery.active?.title).toBe('Refresh hooks?')
  await recovery.confirm()
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(4)
  expect(update).toHaveBeenCalledOnce()
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  read.mockRejectedValueOnce(new ConnectError('List unavailable', Code.PermissionDenied))
  await toggle.trigger('click')
  await flushPromises()
  expect(toggle.attributes('aria-checked')).toBe('false')
  expect(wrapper.get('[role="alert"]').text()).toBe('List unavailable')
})

function mountModes() {
  for (const [key, value] of Object.entries({ DONT_ASK_MODE, fitMode, MODE_ORDER, MODES, useUsersStore })) vi.stubGlobal(key, value)
  vi.stubGlobal('useSessionDefaults', () => ({ prefs: ref({}), save: vi.fn() }))
  return mount(Modes, { global: { components: { ...components, UiToggle, UiNotice }, mocks: { tt }, stubs: { UiIcon: true, UiIconButton: true } } })
}

it('keeps policy controls hidden when a previous connection grants access late', async () => {
  const old = Promise.withResolvers<undefined>()
  const read = vi.spyOn(useUsersStore(), 'loadModePolicy')
    .mockReturnValueOnce(old.promise)
    .mockRejectedValueOnce(new Error('Permission denied'))
  wrapper = mountModes()
  useSessionStore().transport = markRaw(new MockTransport())
  await flushPromises()
  old.resolve(undefined)
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(2)
  expect(wrapper.find('[aria-label="Allow Plan mode for everyone"]').exists()).toBe(false)
})

it('locks policy changes through failure and lets the administrator retry', async () => {
  const deferred = Promise.withResolvers<never>()
  const save = vi.spyOn(useUsersStore(), 'saveModePolicy').mockReturnValueOnce(deferred.promise)
  wrapper = mountModes()
  await flushPromises()
  const toggle = wrapper.get<HTMLButtonElement>('[aria-label="Allow Plan mode for everyone"]')
  await toggle.trigger('click')
  expect(toggle.element.disabled).toBe(true)
  deferred.reject(new Error('[permission_denied] Permission denied'))
  await flushPromises()
  expect(toggle.element.disabled).toBe(false)
  expect(wrapper.get('[role="alert"]').text()).toBe('Permission denied')
  await toggle.trigger('click')
  await flushPromises()
  expect(save).toHaveBeenLastCalledWith(['plan'])
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  expect(wrapper.get<HTMLButtonElement>('[aria-label="Allow Ask mode for everyone"]').element.disabled).toBe(true)
})

it('reloads hooks for the selected session and ignores the previous folder response', async () => {
  const session = useSessionStore()
  const device = useDeviceStore()
  const old = Promise.withResolvers<Awaited<ReturnType<typeof device.listHooks>>>()
  const rows = await device.listHooks({})
  const read = vi.spyOn(device, 'listHooks').mockReturnValueOnce(old.promise).mockResolvedValueOnce([])
  wrapper = mount(Hooks, { global: { components, mocks: { tt }, stubs: { UiNotice: true, UiButton: true } } })
  await flushPromises()
  const next = createSessionState('next')
  next.meta.cwd = '/next'
  session.sessions.next = next
  session.currentId = 'next'
  await flushPromises()
  expect(read).toHaveBeenLastCalledWith({ sessionId: 'next', cwd: '/next' })
  old.resolve(rows)
  await flushPromises()
  expect(wrapper.text()).toContain('No hooks are configured.')
  expect(wrapper.find('[data-hook-row]').exists()).toBe(false)
})

it.each(['read', 'save', 'rollback'])('retires an old mode policy %s when the same transport reconnects', async (operation) => {
  const session = useSessionStore()
  const client = session.transport!
  const connection = useConnectionStore()
  const version = connection.version
  const users = useUsersStore()
  const pending = Promise.withResolvers<PermissionModeName[]>()
  vi.spyOn(client.users(), operation === 'read' ? 'getModePolicy' : 'setModePolicy').mockReturnValueOnce(pending.promise)
  const request = operation === 'read' ? users.loadModePolicy() : users.saveModePolicy(['plan'])
  session.transport = null
  session.transport = client
  expect(connection.version).toBeGreaterThan(version)
  session.disabledModes = ['auto']
  if (operation === 'rollback') {
    pending.reject(new Error('Refused'))
    await expect(request).rejects.toThrow('Refused')
  } else {
    pending.resolve(['plan'])
    await request
  }
  expect(session.disabledModes).toEqual(['auto'])
})
