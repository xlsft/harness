// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, markRaw, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import AccountMenu from '~/components/account/Menu.vue'
import Profile from '~/components/settings/account/Profile.vue'
import { useAccountStore } from '~/stores/account.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

it('shares the menu request on first open and refreshes both views when settings reopens', async () => {
  setActivePinia(createPinia())
  const client = markRaw(new MockTransport())
  useSessionStore().transport = client
  for (const [name, value] of Object.entries({
    tt, computed, onMounted, ref, watch, useAccountStore, useSessionStore, useSettingsModal: vi.fn(), useToast: vi.fn()
  })) vi.stubGlobal(name, value)
  const api = client.account()
  const me = vi.spyOn(api, 'me')
  const wrapper = mount({
    components: { AccountMenu, Profile },
    data: () => ({ open: true }),
    template: '<AccountMenu /><Profile v-if="open" />'
  }, {
    global: {
      mocks: { tt },
      stubs: {
        UiMenu: { template: '<div><slot name="trigger" /></div>' },
        UiMenuItem: true, UiAvatar: true, UiIcon: true, UiGroupChip: true, UiInput: true, UiButton: true,
        UiSettingsRow: true, SettingsAccountMfa: true, SettingsAccountPassword: true
      }
    }
  })
  await flushPromises()
  expect(me).toHaveBeenCalledOnce()
  await wrapper.setData({ open: false })
  await api.update({ name: 'Renamed elsewhere' })
  await wrapper.setData({ open: true })
  await flushPromises()
  expect(me).toHaveBeenCalledTimes(2)
  expect(wrapper.get('[aria-label="Account menu"]').text()).toContain('Renamed elsewhere')
  expect(wrapper.getComponent(Profile).text()).toContain('Renamed elsewhere')
})
