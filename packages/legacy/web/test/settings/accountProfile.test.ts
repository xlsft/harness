// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { UpdateMeRequestSchema, UserSource } from '~/gen/harness/auth/v1/auth_pb'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, markRaw, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import * as desktop from '~~/modules/platform/desktop'
import { useRecoveryStore } from '~/stores/recovery.store'
import AccountMenu from '~/components/account/Menu.vue'
import Profile from '~/components/settings/account/Profile.vue'
import { useAccountStore } from '~/stores/account.store'
import { useConnectionStore } from '~/stores/connection.store'
import { useAccountProfile } from '~/composables/account/useAccountProfile'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import { MockTransport } from '~~/test/fixtures/transport'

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
      components: { UiInput, UiButton },
      stubs: {
        UiMenu: { template: '<div><slot name="trigger" /></div>' },
        UiSettingsSelect: { name: 'Language', props: ['options', 'modelValue'], emits: ['update:modelValue'], template: '<div />' },
        UiMenuItem: true, UiAvatar: true, UiIcon: true, UiGroupChip: true,
        UiSettingsRow: { template: '<div><slot /></div>' }, SettingsAccountMfa: true, SettingsAccountPassword: { name: 'Password', emits: ['changed'], template: '<div />' }
      }
    }
  })
  await flushPromises()
  return { wrapper, api, me, client }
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

it.each([UserSource.LDAP, UserSource.SSO])('hides rename for a directory-managed name (%s)', async (source) => {
  const { wrapper, api, me } = await mountProfile()
  me.mockResolvedValueOnce({ ...await api.me(), source })
  await useAccountStore().load({ force: true })
  expect(wrapper.find('[aria-label="Edit name"]').exists()).toBe(false)
})

it('refreshes the menu across a direct server switch and retires the previous name draft', async () => {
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
  expect(wrapper.find('input[aria-label="Display name"]').exists()).toBe(false)
  await wrapper.get('[aria-label="Edit name"]').trigger('click')
  expect(wrapper.get<HTMLInputElement>('input[aria-label="Display name"]').element.value).toBe('Next account')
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
  expect(update).toHaveBeenCalledExactlyOnceWith(create(UpdateMeRequestSchema, { image: url }))
})

it('submits a display name once and preserves new input during a pending rename', async () => {
  const { wrapper, api } = await mountProfile()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof api.me>>>()
  const update = vi.spyOn(api, 'update').mockReturnValueOnce(pending.promise)
  await wrapper.get('[aria-label="Edit name"]').trigger('click')
  const field = wrapper.get<HTMLInputElement>('input[aria-label="Display name"]')
  await field.setValue(' First ')
  await field.trigger('keydown.enter')
  await field.trigger('keydown.enter')
  await field.setValue('Second')
  pending.resolve({ ...await api.me(), name: 'First' })
  await flushPromises()
  expect(update).toHaveBeenCalledExactlyOnceWith(create(UpdateMeRequestSchema, { name: 'First' }))
  expect(wrapper.get('[aria-label="Account menu"]').text()).toContain('First')
  expect(wrapper.get<HTMLInputElement>('input[aria-label="Display name"]').element.value).toBe('Second')
})

it('does not remove a device from the next account after a delayed revocation', async () => {
  const { wrapper, api } = await mountProfile()
  const pending = Promise.withResolvers<undefined>()
  const revoke = vi.spyOn(api, 'revokeDevice').mockReturnValueOnce(pending.promise)
  const button = wrapper.findAll('button').find(row => row.text() === 'Sign out')!
  await button.trigger('click')
  await button.trigger('click')
  await flushPromises()
  expect(revoke).toHaveBeenCalledExactlyOnceWith('dev_ws')
  const next = markRaw(new MockTransport())
  const devices = await next.account().devices()
  vi.spyOn(next.account(), 'devices').mockResolvedValue(devices.map(device => ({ ...device, name: 'Next host' })))
  useSessionStore().transport = next
  await flushPromises()
  pending.resolve(undefined)
  await flushPromises()
  expect(wrapper.text()).toContain('Next host')
  expect(wrapper.text()).not.toContain('build-box')
  expect(wrapper.findAll('button').filter(row => row.text() === 'Sign out')).toHaveLength(2)
})

it('does not resurrect a revoked device from an older password refresh', async () => {
  const { wrapper, api } = await mountProfile()
  const previous = await api.devices()
  const pending = Promise.withResolvers<typeof previous>()
  const read = vi.spyOn(api, 'devices').mockReturnValueOnce(pending.promise)
  wrapper.getComponent({ name: 'Password' }).vm.$emit('changed')
  await flushPromises()
  expect(read).toHaveBeenCalledOnce()
  const button = wrapper.findAll('button').find(row => row.text() === 'Sign out')!
  await button.trigger('click')
  await button.trigger('click')
  await flushPromises()
  expect(wrapper.text()).not.toContain('build-box')
  pending.resolve(previous)
  await flushPromises()
  expect(wrapper.text()).not.toContain('build-box')
  expect(wrapper.text()).toContain('old-laptop')
})

it('retires device confirmations on disconnect and reads once on reconnect', async () => {
  const { wrapper } = await mountProfile()
  const session = useSessionStore()
  await wrapper.findAll('button').find(button => button.text() === 'Sign out')!.trigger('click')
  expect(wrapper.text()).toContain('Sign out?')
  session.transport = null
  await flushPromises()
  expect(wrapper.text()).not.toContain('build-box')
  expect(wrapper.find('[aria-label="Edit name"]').exists()).toBe(false)
  const next = markRaw(new MockTransport())
  const devices = vi.spyOn(next.account(), 'devices')
  const me = vi.spyOn(next.account(), 'me')
  session.transport = next
  await flushPromises()
  expect(devices).toHaveBeenCalledOnce()
  expect(me).toHaveBeenCalledOnce()
  expect(wrapper.text()).toContain('build-box')
  expect(wrapper.text()).not.toContain('Sign out?')
})

it('reloads a standalone profile when the connection store was initialized before the account store', async () => {
  setActivePinia(createPinia())
  vi.stubGlobal('useToast', vi.fn())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport())
  useConnectionStore()
  const wrapper = mount({ setup: useAccountProfile, template: '<div>{{ profile?.name }}</div>' })
  await flushPromises()
  const next = markRaw(new MockTransport())
  await next.account().update({ name: 'Next account' })
  const read = vi.spyOn(next.account(), 'me')
  session.transport = next
  await flushPromises()
  expect(read).toHaveBeenCalledOnce()
  expect(wrapper.text()).toBe('Next account')
})

it('recovers a failed desktop sign-out after confirmation', async () => {
  const mode = vi.spyOn(desktop, 'isDesktop').mockReturnValue(true)
  const logout = vi.spyOn(desktop, 'logout').mockRejectedValue(new Error('offline'))
  try {
    const { wrapper } = await mountProfile()
    const button = wrapper.getComponent(Profile).findAll('button').filter(row => row.text() === 'Sign out').at(-1)!
    await button.trigger('click')
    await flushPromises()
    const recovery = useRecoveryStore()
    expect(recovery.active?.title).toBe('Could not sign out')
    expect(logout).toHaveBeenCalledOnce()
    await recovery.confirm()
    expect(logout).toHaveBeenCalledTimes(2)
    recovery.cancel()
  } finally {
    mode.mockRestore()
    logout.mockRestore()
  }
})

it('offers the device language in the desktop account only', async () => {
  const mode = vi.spyOn(desktop, 'isDesktop').mockReturnValue(false)
  try {
    const { wrapper, client } = await mountProfile()
    expect(wrapper.findComponent({ name: 'Language' }).exists()).toBe(false)
    await wrapper.setData({ open: false })
    mode.mockReturnValue(true)
    await wrapper.setData({ open: true })
    const language = wrapper.getComponent({ name: 'Language' })
    expect(language.props('modelValue')).toBe('en')
    expect(language.props('options')).toEqual([
      { value: 'en', label: 'English' },
      { value: 'ru', label: 'Русский' },
      { value: 'zh-Hans', label: '简体中文' }
    ])
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    try {
      language.vm.$emit('update:modelValue', 'en')
      expect(reload).not.toHaveBeenCalled()
      language.vm.$emit('update:modelValue', 'ru')
      expect(localStorage.getItem('harness-locale')).toBe('ru')
      await flushPromises()
      expect(client.accountLocale).toBe('ru')
      expect(reload).toHaveBeenCalledOnce()
    } finally {
      localStorage.removeItem('harness-locale')
      reload.mockRestore()
    }
  } finally {
    mode.mockRestore()
  }
})
