// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { MockRemoteApi } from '~/lib/remote/mock'
import Remote from '~/components/settings/hosts/Remote.vue'
import SettingsChatBotForm from '~/components/settings/chat/BotForm.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiSettingsSection from '~~/modules/ui/components/layout/settings-section/SettingsSection.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

it('refreshes remote settings only after accepting a personal bot and allows retry with the draft', async () => {
  const rejected = Promise.withResolvers<never>()
  const remote = Object.assign(new MockRemoteApi(), { connected: true })
  const token = '123:demodemodemodemodemo'
  const putMyBot = vi.spyOn(remote, 'putMyBot').mockReturnValueOnce(rejected.promise)
  const identities = vi.spyOn(remote, 'identities')
  for (const [name, value] of Object.entries({
    tt, computed, onMounted, reactive, ref,
    useAccess: () => ({ load: vi.fn(), can: () => false }),
    useSettingsModal: vi.fn(),
    useRemoteStore: () => remote,
    useHostsStore: () => ({ list: async () => [] }),
    usePreferencesStore: () => ({ read: async () => ({}) }),
    useSessionStore: () => ({ refreshDeviceSettings: vi.fn(), deviceSettings: {} })
  })) vi.stubGlobal(name, value)
  const wrapper = mount(Remote, {
    global: {
      mocks: { tt },
      components: { SettingsChatBotForm, UiButton, UiInput, UiNotice, UiSettingsSection },
      stubs: { UiIcon: true, UiSelect: true, UiSettingsRow: true, UiToggle: true, SettingsMonogram: true }
    }
  })
  await flushPromises()
  await wrapper.get('button').trigger('click')
  const form = wrapper.get('form')
  await form.get('input').setValue(' ' + token + ' ')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(putMyBot).toHaveBeenCalledExactlyOnceWith({ botToken: token, enabled: true, delivery: 'auto' })
  rejected.reject(new Error('[invalid_argument] Check the token'))
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Check the token')
  expect(form.get<HTMLInputElement>('input').element.value).toBe(' ' + token + ' ')
  expect(identities).toHaveBeenCalledOnce()
  await form.trigger('submit')
  await flushPromises()
  expect(identities).toHaveBeenCalledTimes(2)
  expect(wrapper.find('form[aria-label="Your own Telegram bot"]').exists()).toBe(false)
  expect(wrapper.text()).toContain('@my_demo_bot')
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})
