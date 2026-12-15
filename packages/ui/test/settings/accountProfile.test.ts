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
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function mountProfile() {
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
      components: { UiInput },
      stubs: {
        UiMenu: { template: '<div><slot name="trigger" /></div>' },
        UiMenuItem: true, UiAvatar: true, UiIcon: true, UiGroupChip: true, UiButton: true,
        UiSettingsRow: true, SettingsAccountMfa: true, SettingsAccountPassword: true
      }
    }
  })
  await flushPromises()
  return { wrapper, api, me }
}

it('shares the menu request on first open and refreshes both views when settings reopens', async () => {
  const { wrapper, api, me } = await mountProfile()
  expect(me).toHaveBeenCalledOnce()
  await wrapper.setData({ open: false })
  await api.update({ name: 'Renamed elsewhere' })
  await wrapper.setData({ open: true })
  await flushPromises()
  expect(me).toHaveBeenCalledTimes(2)
  expect(wrapper.get('[aria-label="Account menu"]').text()).toContain('Renamed elsewhere')
  expect(wrapper.getComponent(Profile).text()).toContain('Renamed elsewhere')
})

it('refreshes the menu across a direct server switch and leaves the editor mounted', async () => {
  const { wrapper, api, me } = await mountProfile()
  await wrapper.get('[aria-label="Edit name"]').trigger('click')
  await wrapper.get('input[aria-label="Display name"]').setValue('Local draft')
  const old = Promise.withResolvers<Awaited<ReturnType<typeof api.me>>>()
  me.mockReturnValueOnce(old.promise)
  const pending = useAccountStore().load({ force: true })
  const next = markRaw(new MockTransport())
  await next.account().update({ name: 'Next account' })
  const read = vi.spyOn(next.account(), 'me')
  useSessionStore().transport = next
  await flushPromises()
  old.resolve(await api.me())
  await pending
  expect(read).toHaveBeenCalledOnce()
  expect(wrapper.get('[aria-label="Account menu"]').text()).toContain('Next account')
  expect(wrapper.get<HTMLInputElement>('input[aria-label="Display name"]').element.value).toBe('Local draft')
})

it('does not send an avatar prepared for a previous connection to the next account', async () => {
  const { wrapper, api } = await mountProfile()
  const image = Promise.withResolvers<string>()
  const convert = vi.fn(() => image.promise)
  vi.stubGlobal('avatarDataUrl', convert)
  const previous = vi.spyOn(api, 'update')
  const picker = wrapper.get<HTMLInputElement>('input[type=file]')
  Object.defineProperty(picker.element, 'files', { value: [new File(['image'], 'avatar.png')] })
  await picker.trigger('change')
  const next = markRaw(new MockTransport())
  const update = vi.spyOn(next.account(), 'update')
  useSessionStore().transport = next
  const url = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'
  image.resolve(url)
  await flushPromises()
  expect(convert).toHaveBeenCalledOnce()
  expect(previous).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
  await picker.trigger('change')
  await flushPromises()
  expect(update).toHaveBeenCalledExactlyOnceWith({ image: url })
})
