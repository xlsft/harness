// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, markRaw, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsPage from '~/components/settings/Page.vue'
import SettingsUsersFrame from '~/components/settings/users/Frame.vue'
import { useAccess } from '~/composables/users/useAccess'
import { useRoles } from '~/composables/users/useRoles'
import type { UserView } from '~/lib/users/types'
import { useConnectionStore } from '~/stores/connection.store'
import { usePreferencesStore } from '~/stores/preferences.store'
import { useSessionStore } from '~/stores/session.store'
import { useUsersStore } from '~/stores/users.store'
import { tt } from '~~/modules/locales/runtime'
import UiDisclosureRow from '~~/modules/ui/components/layout/disclosure-row/DisclosureRow.vue'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function server() {
  const transport = markRaw(new MockTransport())
  vi.spyOn(transport.enterprise(), 'access').mockResolvedValue({ role: 'admin', capabilities: ['users.read', 'users.write'] })
  return transport
}

function setup(transport: MockTransport) {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = transport
  for (const [name, value] of Object.entries({
    computed, onMounted, ref, watch, tt, useAccess, useConnectionStore, usePreferencesStore, useRoles, useUsersStore,
    formatAge: String,
    useEnterpriseStore: () => ({}),
    useSettingsModal: () => ({ section: ref('users'), setSection: vi.fn() }),
    useToast: () => ({ add: vi.fn() })
  })) vi.stubGlobal(name, value)
  const wrapper = mount(SettingsPage, {
    global: {
      components: { UiDisclosureRow, SettingsUsersFrame },
      mocks: { tt },
      stubs: {
        UiSettingsSection: { template: '<section><slot /></section>' },
        UiButton: { template: '<button><slot /></button>' },
        UiIcon: true, UiAvatar: true, UiInput: true, UiToggle: true, UiSelect: true, UiNotice: true,
        SettingsSecret: true, SettingsUsersLimits: true, SettingsUsersGroups: true, SettingsUsersConnections: true,
        SettingsAppearanceFrame: true, SettingsAccountUsage: true, SettingsSessionsSandbox: true, SettingsSessionsHooks: true,
        SettingsConnectionsCodeHosts: true, SettingsHostsFrame: true, SettingsConnectionsCatalog: true,
        SettingsHostsRemote: true, SettingsChatFrame: true, SettingsSessionsFrame: true, SettingsSessionsMemory: true,
        SettingsImportFrame: true, SettingsModelsProviders: true, SettingsModelsLocal: true, SettingsModelsAcp: true,
        SettingsSearchFrame: true, SettingsSpeechFrame: true, SettingsModelsImages: true, SettingsComputerFrame: true,
        SettingsHostsSsh: true, SettingsUsersRoles: true, SettingsIdentityLdap: true, SettingsIdentitySso: true,
        SettingsIdentityProvisioning: true, SettingsAuditFrame: true, SettingsPolicyFrame: true, SettingsAccountProfile: true,
        SettingsAboutFrame: true
      }
    }
  })
  return { wrapper, session }
}

it('loads the new server directory in an open settings page and discards the old response', async () => {
  const first = server()
  const second = server()
  const [user] = await first.users().list()
  const delayed = Promise.withResolvers<UserView[]>()
  const list = vi.spyOn(first.users(), 'list').mockReturnValueOnce(delayed.promise)
  vi.spyOn(second.users(), 'list').mockResolvedValue([{ ...user!, name: 'New account' }])
  const { wrapper, session } = setup(first)
  await flushPromises()
  expect(list).toHaveBeenCalledOnce()
  session.transport = second
  await flushPromises()
  expect(wrapper.text()).toContain('New account')
  delayed.resolve([{ ...user!, name: 'Previous account' }])
  await flushPromises()
  expect(wrapper.text()).not.toContain('Previous account')
  expect(wrapper.text()).toContain('New account')
})

it('clears the selected account and unfinished creation form even if the next server reuses its ID', async () => {
  const { wrapper, session } = setup(server())
  await flushPromises()
  await wrapper.get('[aria-expanded="false"]').trigger('click')
  await wrapper.findAll('button').find(button => button.text() === tt('Add user'))!.trigger('click')
  expect(wrapper.find('form').exists()).toBe(true)
  session.transport = server()
  await flushPromises()
  expect(wrapper.get('[aria-expanded]').attributes('aria-expanded')).toBe('false')
  expect(wrapper.find('form').exists()).toBe(false)
})

it('keeps the directory closed when a replacement server denies access', async () => {
  const { wrapper, session } = setup(server())
  await flushPromises()
  expect(wrapper.findComponent(SettingsUsersFrame).exists()).toBe(true)
  session.transport = null
  await flushPromises()
  expect(wrapper.findComponent(SettingsUsersFrame).exists()).toBe(false)
  const restricted = server()
  vi.mocked(restricted.enterprise().access).mockResolvedValue({ role: 'user', capabilities: [] })
  const list = vi.spyOn(restricted.users(), 'list')
  session.transport = restricted
  await flushPromises()
  expect(restricted.enterprise().access).toHaveBeenCalledOnce()
  expect(wrapper.findComponent(SettingsUsersFrame).exists()).toBe(false)
  expect(list).not.toHaveBeenCalled()
})
