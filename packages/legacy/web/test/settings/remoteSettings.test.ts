// @vitest-environment happy-dom
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import { ChatProvider } from '~/gen/harness/chat/v1/chat_pb'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { MockRemoteApi } from '~~/test/fixtures/settings/remote'
import Remote from '~/components/settings/hosts/Remote.vue'
import SettingsChatBotForm from '~/components/settings/chat/BotForm.vue'
import { tt } from '~~/modules/locales/runtime'
import AppExternalLink from '~~/modules/platform/components/AppExternalLink.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import UiSettingsSelect from '~~/modules/ui/components/layout/settings-select/SettingsSelect.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiSettingsSection from '~~/modules/ui/components/layout/settings-section/SettingsSection.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const token = '123:demodemodemodemodemo'

async function setup(configured = false) {
  const connection = reactive({ version: 1 })
  const remote = Object.assign(new MockRemoteApi(), { connected: true })
  if (configured) await remote.putMyBot({ botToken: token, enabled: true, delivery: 'auto' })
  const refreshDeviceSettings = vi.fn()
  const list = vi.fn(async () => [])
  const update = vi.fn()
  const read = vi.fn(async () => ({ chatDefaults: { deviceId: '', folder: '', mode: '', agentHostId: 'host', repositoryKey: 'saved' } }))
  const machines = vi.spyOn(remote, 'machines')
  const myBot = vi.spyOn(remote, 'myBot')
  const identities = vi.spyOn(remote, 'identities')
  for (const [name, value] of Object.entries({
    tt, computed, onMounted, reactive, ref,
    useAccess: () => ({ load: vi.fn(), can: () => false }),
    useSettingsModal: vi.fn(),
    useConnectionStore: () => connection,
    useRemoteStore: () => remote,
    useHostsStore: () => ({ list }),
    usePreferencesStore: () => ({ read, update }),
    useSessionStore: () => ({ refreshDeviceSettings, deviceSettings: {} })
  })) vi.stubGlobal(name, value)
  const wrapper = mount(Remote, {
    global: {
      mocks: { tt },
      components: { AppExternalLink, SettingsProviderRemove, UiSettingsSelect, UiField, SettingsChatBotForm, UiButton, UiInput, UiNotice, UiSettingsSection },
      stubs: { UiModal: { template: '<div><slot /></div>' }, UiIconButton: true, UiIcon: true, UiSelect: true, UiSettingsToggle: true, UiMonogram: true }
    }
  })
  return { connection, remote, wrapper, identities, myBot, machines, refreshDeviceSettings, list, read, update }
}

it('refreshes remote settings only after accepting a personal bot and allows retry with the draft', async () => {
  const rejected = Promise.withResolvers<never>()
  const { remote, wrapper, identities } = await setup()
  const putMyBot = vi.spyOn(remote, 'putMyBot').mockReturnValueOnce(rejected.promise)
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

it('keeps the destination draft while bot changes refresh chat availability', async () => {
  const { remote, wrapper, identities, myBot, machines, refreshDeviceSettings, list, read } = await setup(true)
  const deleteMyChatBot = vi.spyOn(remote, 'deleteMyChatBot')
  await flushPromises()
  const repository = wrapper.get<HTMLInputElement>('input[aria-label="Repository"]')
  await repository.setValue('draft')
  await wrapper.findAll('button').find(button => button.text() === 'Change')!.trigger('click')
  await wrapper.get('form[aria-label="Your own Telegram bot"]').trigger('submit')
  await flushPromises()
  expect(repository.element.value).toBe('draft')
  const remove = wrapper.findAll('button').find(button => button.text() === 'Remove')!
  await Promise.all([remove.trigger('click'), remove.trigger('click')])
  expect(deleteMyChatBot).not.toHaveBeenCalled()
  await wrapper.get('[aria-label="Confirm name"]').setValue('my_demo_bot')
  const confirm = wrapper.findAll('button').find(button => button.text() === 'Confirm')!
  await Promise.all([confirm.trigger('click'), confirm.trigger('click')])
  expect(deleteMyChatBot).toHaveBeenCalledExactlyOnceWith({ provider: ChatProvider.TELEGRAM })
  await flushPromises()
  expect(wrapper.find('input[aria-label="Repository"]').exists()).toBe(false)
  expect(identities).toHaveBeenCalledTimes(3)
  for (const load of [myBot, machines, refreshDeviceSettings, list, read]) expect(load).toHaveBeenCalledOnce()
})

it('saves a destination once and only acknowledges the submitted draft', async () => {
  const { wrapper, read, update } = await setup(true)
  const pending = Promise.withResolvers<undefined>()
  update.mockReturnValueOnce(pending.promise)
  await flushPromises()
  const repository = wrapper.get('input[aria-label="Repository"]')
  await repository.setValue('  first  ')
  const form = wrapper.get('form')
  await Promise.all([form.trigger('submit'), form.trigger('submit')])
  expect(update).toHaveBeenCalledExactlyOnceWith({ chatDefaults: { deviceId: '', folder: '', mode: '', agentHostId: 'host', repositoryKey: 'first' } })
  await repository.setValue('second')
  read.mockResolvedValue({ chatDefaults: { deviceId: '', folder: '', mode: '', agentHostId: 'host', repositoryKey: 'first' } })
  pending.resolve(undefined)
  await flushPromises()
  expect(wrapper.text()).not.toContain('Saved')
  await form.trigger('submit')
  await flushPromises()
  expect(update).toHaveBeenCalledTimes(2)
  expect(wrapper.text()).toContain('Saved')
  await repository.setValue('third')
  expect(wrapper.text()).not.toContain('Saved')
})

it('retains a local destination until an external change is acknowledged', async () => {
  const { wrapper, read, update } = await setup(true)
  await flushPromises()
  const repository = wrapper.get<HTMLInputElement>('input[aria-label="Repository"]')
  await repository.setValue('local')
  read.mockResolvedValue({ chatDefaults: { deviceId: '', folder: '', mode: '', agentHostId: 'host', repositoryKey: 'other' } })
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.text()).toContain('changed on another device')
  expect(update).not.toHaveBeenCalled()
  expect(repository.element.value).toBe('local')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(update).toHaveBeenCalledOnce()
})

it('retires a pending bot save and discards credentials when the server changes', async () => {
  const { connection, remote, wrapper, identities } = await setup()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof remote.putMyBot>>>()
  vi.spyOn(remote, 'putMyBot').mockReturnValueOnce(pending.promise)
  await flushPromises()
  await wrapper.get('button').trigger('click')
  const form = wrapper.get('form')
  await form.get('input').setValue(token)
  await form.trigger('submit')
  connection.version++
  await flushPromises()
  expect(wrapper.find('form').exists()).toBe(false)
  const previous = await new MockRemoteApi().putMyBot({ botToken: token, enabled: true, delivery: 'auto' })
  pending.resolve(previous)
  await flushPromises()
  expect(identities).toHaveBeenCalledTimes(2)
  expect(wrapper.text()).not.toContain(previous.botUsername)
})

it('keeps the newest personal link when an earlier request completes last', async () => {
  const { remote, wrapper } = await setup(true)
  await flushPromises()
  const first = Promise.withResolvers<Awaited<ReturnType<typeof remote.startChatLink>>>()
  const link = await remote.startChatLink({ provider: ChatProvider.TELEGRAM, personalBot: true })
  vi.spyOn(remote, 'startChatLink').mockReturnValueOnce(first.promise).mockResolvedValueOnce(link)
  const create = wrapper.findAll('button').find(button => button.text() === 'Create link')!
  await create.trigger('click')
  await create.trigger('click')
  await flushPromises()
  first.resolve({ ...link, deepLink: link.deepLink + 'old' })
  await flushPromises()
  expect(wrapper.get('a').attributes()).toMatchObject({ href: link.deepLink, rel: 'noopener noreferrer' })
  expect(wrapper.text()).not.toContain('/start')
})

it('clears a personal bot token on cancel and when switching servers', async () => {
  const { wrapper, connection } = await setup(true)
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  const input = () => wrapper.get<HTMLInputElement>('form[aria-label="Your own Telegram bot"] input')
  await click('Change')
  await input().setValue('discard')
  await click('Cancel')
  await click('Change')
  expect(input().element.value).toBe('')
  await input().setValue('other server')
  connection.version++
  await flushPromises()
  await click('Change')
  expect(input().element.value).toBe('')
})
