// @vitest-environment happy-dom
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import { ChatProvider } from '~/gen/harness/chat/v1/chat_pb'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsAddButton from '~/components/settings/AddButton.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import SettingsProviderEntry from '~/components/settings/provider/Entry.vue'
import SettingsProviderTile from '~/components/settings/provider/Tile.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import ChatFrame from '~/components/settings/chat/Frame.vue'
import SettingsChatEditor from '~/components/settings/chat/Editor.vue'
import SettingsChatBotForm from '~/components/settings/chat/BotForm.vue'
import type { ChatAppInput, ChatAppView, ChatKind } from '~/lib/remote/types'
import { tt } from '~~/modules/locales/runtime'
import UiSettingsSelect from '~~/modules/ui/components/layout/settings-select/SettingsSelect.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'
import UiButton from '../modules/ui/components/element/button/Button.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'
import UiToggle from '../modules/ui/components/form/toggle/Toggle.vue'
import UiNotice from '../modules/ui/components/feedback/notice/Notice.vue'
import UiSettingsRow from '../modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiSettingsSection from '../modules/ui/components/layout/settings-section/SettingsSection.vue'

const global = {
  mocks: { tt },
  components: { SettingsProviderRemove, SettingsAddButton, SettingsAddDialog, SettingsProviderEntry, SettingsProviderTile, UiField, UiSettingsSelect, UiSettingsToggle, SettingsChatBotForm, SettingsChatEditor, UiButton, UiInput, UiToggle, UiNotice, UiSettingsRow, UiSettingsSection },
  stubs: { SettingsLoader: true, UiModal: { template: '<div><slot /></div>' }, UiIconButton: true, UiMonogram: true, UiSelect: true, UiIcon: true }
}

function app(provider: ChatKind): ChatAppView {
  return {
    provider, enabled: true, configured: true, teamId: 'team', teamName: 'demo', botUserId: '',
    lastError: '', lastEventAt: '', disabledByPolicy: false, requestUrl: '', matchByEmail: true,
    delivery: 'polling', activeDelivery: 'polling'
  }
}

describe('chat bot editors', () => {
  const chatApp = vi.fn(async (provider: ChatKind) => app(provider))
  const putChatApp = vi.fn(async (input: ChatAppInput) => app(input.provider!))
  const deleteChatApp = vi.fn()

  beforeEach(() => {
    const useRemoteStore = () => ({ chatApp, putChatApp, deleteChatApp })
    for (const [name, value] of Object.entries({ tt, computed, ref, onMounted, useRemoteStore, useToast: () => ({ add: vi.fn() }) })) vi.stubGlobal(name, value)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('isolates pending work, credentials and delivery settings by provider', async () => {
    const pending = Promise.withResolvers<ChatAppView>()
    putChatApp.mockReturnValueOnce(pending.promise)
    const wrapper = mount(ChatFrame, { global })
    await flushPromises()
    expect(wrapper.find('form').exists()).toBe(false)
    await wrapper.get('button[aria-label=Slack]').trigger('click')
    await wrapper.get('button[aria-label=Telegram]').trigger('click')
    const slack = wrapper.get('form[aria-label=Slack]')
    const telegram = wrapper.get('form[aria-label=Telegram]')
    const token = slack.get<HTMLInputElement>('[aria-label="Bot token"]')
    const secret = slack.get<HTMLInputElement>('[aria-label="Signing secret"]')
    const bot = telegram.get<HTMLInputElement>('[aria-label="Telegram bot token"]')
    await token.setValue(' slack ')
    await secret.setValue(' secret ')
    await slack.trigger('submit')
    await slack.trigger('submit')
    expect(token.element.disabled).toBe(true)
    expect(bot.element.disabled).toBe(false)
    await bot.setValue(' bot ')
    await telegram.trigger('submit')
    await flushPromises()
    expect(putChatApp.mock.calls).toStrictEqual([
      [{ provider: 'slack', botToken: 'slack', signingSecret: 'secret', enabled: true, matchByEmail: true }],
      [{ provider: 'telegram', botToken: 'bot', delivery: 'polling', enabled: true, matchByEmail: false }]
    ])
    expect(bot.element.value).toBe('')
    expect(secret.element.value).toBe(' secret ')
    pending.resolve(app('slack'))
    await flushPromises()
    expect(token.element.value).toBe('')
    expect(secret.element.value).toBe('')
  })

  it('retains the failed draft for retry, clearing secrets and saved status on removal', async () => {
    putChatApp.mockRejectedValueOnce(new Error('[invalid_argument] Check the token'))
    chatApp.mockResolvedValueOnce(app('telegram')).mockResolvedValueOnce({ ...app('telegram'), configured: false })
    const wrapper = mount(SettingsChatEditor, { global, props: { provider: 'telegram' } })
    await flushPromises()
    await wrapper.get('button[aria-label=Telegram]').trigger('click')
    const token = wrapper.get('input')
    await token.setValue('retry')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role=alert]').text()).toBe('Check the token')
    expect(token.element.value).toBe('retry')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role=status]').text()).toBe('Saved')
    await wrapper.findAll('button').find(button => button.text() === 'Remove')!.trigger('click')
    expect(deleteChatApp).not.toHaveBeenCalled()
    await wrapper.get('[aria-label="Confirm name"]').setValue('demo')
    await wrapper.findAll('button').find(button => button.text() === 'Confirm')!.trigger('click')
    await flushPromises()
    expect(deleteChatApp).toHaveBeenCalledWith({ provider: ChatProvider.TELEGRAM })
    expect(wrapper.find('[role=status]').exists()).toBe(false)
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.emitted('loaded')?.at(-1)).toEqual([false])
    await wrapper.setProps({ adding: true })
    expect(wrapper.get('input').element.value).toBe('')
  })

  it('offers only unconfigured apps and clears the draft when going back', async () => {
    chatApp.mockResolvedValueOnce({ ...app('slack'), configured: false })
    const wrapper = mount(ChatFrame, { global })
    await flushPromises()
    expect(wrapper.findAllComponents(SettingsProviderTile).map(tile => tile.props('name'))).toEqual(['Telegram'])
    await wrapper.getComponent(SettingsAddButton).trigger('click')
    expect(wrapper.findAllComponents(SettingsProviderEntry)).toHaveLength(1)
    await wrapper.getComponent(SettingsProviderEntry).trigger('click')
    await wrapper.get('[aria-label="Bot token"]').setValue('draft')
    wrapper.getComponent(SettingsAddDialog).vm.$emit('back')
    await flushPromises()
    await wrapper.getComponent(SettingsProviderEntry).trigger('click')
    expect(wrapper.get<HTMLInputElement>('[aria-label="Bot token"]').element.value).toBe('')
    await wrapper.get('[aria-label="Bot token"]').setValue('bot')
    await wrapper.get('[aria-label="Signing secret"]').setValue('secret')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.findAllComponents(SettingsProviderTile)).toHaveLength(2)
    expect(wrapper.findComponent(SettingsAddButton).exists()).toBe(false)
  })

  it('keeps personal bot fields independent of the organization and allows cancellation', async () => {
    const modelValue = { botToken: '', enabled: true, delivery: 'auto' as const }
    const wrapper = mount(SettingsChatBotForm, { global, props: { modelValue, personal: true, configured: false, provider: 'telegram' } })
    expect(wrapper.findAll('input')).toHaveLength(1)
    await wrapper.get('input').setValue('own')
    await wrapper.get('[role=switch]').trigger('click')
    expect(modelValue).toStrictEqual({ botToken: 'own', enabled: false, delivery: 'auto' })
    await wrapper.get('button[type=button]:not([role=switch])').trigger('click')
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })
})
