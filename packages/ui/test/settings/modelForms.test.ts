// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { type ComponentPublicInstance, computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SettingsModelsImageRoles from '~/components/settings/models/ImageRoles.vue'
import Images from '~/components/settings/models/Images.vue'
import Local from '~/components/settings/models/Local.vue'
import Kind from '~/components/settings/speech/Kind.vue'
import { MockImagesApi } from '~/lib/images/mock'
import { MockSpeechApi } from '~/lib/speech/mock'
import { tt } from '~~/modules/locales/runtime'
import SettingsAddRow from '~/components/settings/AddRow.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

const global = {
  components: { SettingsAddRow, SettingsModelsImageRoles, UiButton, UiInput, UiSettingsToggle },
  mocks: { tt },
  stubs: {
    UiSettingsSection: { template: '<section><slot /></section>' },
    UiSettingsRow: true, UiIcon: true, UiIconButton: true, UiToggle: true, UiSelect: true, UiNotice: true,
    SettingsLink: true, SettingsMonogram: true
  }
}
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  for (const [key, value] of Object.entries({
    tt, computed, onBeforeUnmount, onMounted, reactive, ref, watch,
    useDeviceStore: () => ({}), useProvidersStore: () => ({}), useModelsStore: () => ({}),
    usePreferencesStore: () => ({}), useSessionStore: () => ({}), useAutoReadAloud: () => ref(false)
  })) vi.stubGlobal(key, value)
})

async function open(wrapper: VueWrapper, label: string) {
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  return wrapper.get('form')
}

it('shares a single submission for an image model and keeps its draft on failure', async () => {
  const images = new MockImagesApi()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof images.add>>>()
  const add = vi.spyOn(images, 'add').mockReturnValueOnce(pending.promise)
  vi.stubGlobal('useImagesStore', () => images)
  const wrapper = mount(Images, { props: { serverOnly: true }, global })
  const form = await open(wrapper, 'Add model')
  await form.get('input').setValue('custom-image')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(add).toHaveBeenCalledOnce()
  pending.reject(new Error('unavailable'))
  await flushPromises()
  expect(form.get('input').element.value).toBe('custom-image')
  await form.trigger('submit')
  await flushPromises()
  expect(add).toHaveBeenCalledTimes(2)
  expect(wrapper.find('form').exists()).toBe(false)
})

it('stages roles on a draft and waits for approval on an existing image model', async () => {
  const images = new MockImagesApi()
  const add = vi.spyOn(images, 'add')
  const update = vi.spyOn(images, 'update')
  vi.stubGlobal('useImagesStore', () => images)
  const wrapper = mount(Images, { props: { serverOnly: true }, global })
  const form = await open(wrapper, 'Add model')
  const [user, admin] = form.findAll('button[aria-pressed]')
  await user!.trigger('click')
  await admin!.trigger('click')
  await user!.trigger('click')
  expect(update).not.toHaveBeenCalled()
  await form.get('input').setValue('custom-image')
  await form.trigger('submit')
  await flushPromises()
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ roles: ['admin'] }))

  const saved = wrapper.get('[aria-label="Who may use it"] button')
  const pending = Promise.withResolvers<never>()
  update.mockReturnValueOnce(pending.promise)
  await saved.trigger('click')
  expect(update).toHaveBeenCalledWith('gpt-image', { roles: ['user'] })
  expect(saved.attributes('disabled')).toBeDefined()
  pending.reject(new Error('denied'))
  await flushPromises()
  expect(saved.attributes('aria-pressed')).toBe('false')
  await saved.trigger('click')
  await flushPromises()
  expect(saved.attributes('aria-pressed')).toBe('true')
})

it('refreshes local providers once after a custom endpoint is added', async () => {
  const pending = Promise.withResolvers<undefined>()
  const add = vi.fn(() => pending.promise)
  const list = vi.fn(async () => ({ providers: [], disabledByPolicy: false }))
  vi.stubGlobal('useModelsStore', () => ({ list, add }))
  const form = await open(mount(Local, { global }), 'Add')
  await form.get('input[aria-label="Base URL"]').setValue('http://localhost:8000')
  await form.trigger('submit')
  await form.trigger('submit')
  pending.resolve(undefined)
  await flushPromises()
  expect(add).toHaveBeenCalledOnce()
  expect(list.mock.calls).toEqual([[{ refresh: false }], [{ refresh: true }]])
})

it('submits a speech provider key once and reloads after success', async () => {
  const speech = new MockSpeechApi()
  const pending = Promise.withResolvers<undefined>()
  const setProviderKey = vi.fn(() => pending.promise)
  vi.stubGlobal('useSpeechStore', () => ({ setProviderKey }))
  const { providers } = await speech.listProviders('stt')
  const wrapper = mount(Kind, {
    props: { providers, kind: 'stt', settings: await speech.getSettings(), models: [], canManageGlobal: true },
    global
  })
  const form = await open(wrapper, 'Set key')
  await form.get('input').setValue('token')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(setProviderKey).toHaveBeenCalledOnce()
  expect(wrapper.emitted('reload')).toBeUndefined()
  pending.resolve(undefined)
  await flushPromises()
  expect(wrapper.emitted('reload')).toEqual([[]])
})

async function mountVoiceSettings(speech: MockSpeechApi) {
  vi.stubGlobal('useSpeechStore', () => speech)
  const { providers } = await speech.listProviders('tts')
  const settings = await speech.getSettings()
  const wrapper = mount(Kind, {
    props: { providers, kind: 'tts', settings, models: [], canManageGlobal: false },
    global: {
      ...global,
      stubs: {
        ...global.stubs,
        UiSettingsRow: { template: '<div><slot /></div>' },
        UiToggle: false,
        UiSelect: { name: 'UiSelect', props: ['options'], template: '<button />' }
      }
    }
  })
  return { wrapper, settings, providers }
}

it('changes automatic reading locally without updating the speech provider', async () => {
  const autoRead = ref(false)
  vi.stubGlobal('useAutoReadAloud', () => autoRead)
  const { wrapper } = await mountVoiceSettings(new MockSpeechApi())
  await wrapper.get('[aria-label="Read answers automatically"]').trigger('click')
  expect(autoRead.value).toBe(true)
  expect(wrapper.emitted('update')).toBeUndefined()
})

it('ignores a voice list returned after switching back to another provider', async () => {
  const speech = new MockSpeechApi()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof speech.listVoices>>>()
  const list = vi.spyOn(speech, 'listVoices').mockReturnValueOnce(delayed.promise)
  const { wrapper, settings, providers } = await mountVoiceSettings(speech)
  const remote = providers.find(item => item.listsVoices)!
  const tts = { ...settings.tts, providerId: remote.id }
  await wrapper.setProps({ settings: { ...settings, tts } })
  expect(list).toHaveBeenCalledOnce()
  await wrapper.setProps({ settings })
  const options = () => wrapper.getComponent<ComponentPublicInstance>('[aria-label="Voice"]').props('options')
  const current = options()
  delayed.resolve(remote.voices)
  await flushPromises()
  expect(options()).toEqual(current)
})

it('targets the active speech scope while provider selection resets only the selected scope', async () => {
  const { wrapper, settings } = await mountVoiceSettings(new MockSpeechApi())
  const choose = (label: string, value: string) => wrapper.getComponent<ComponentPublicInstance>(`[aria-label="${label}"]`).vm.$emit('update:modelValue', value)
  choose('Voice', 'ash')
  choose('Provider on this device', 'macos-say')
  const device = { providerId: 'macos-say', model: '', voice: 'Samantha', speed: 1.5 }
  await wrapper.setProps({ settings: { ...settings, device: { ...settings.device, tts: device }, tts: device } })
  choose('Voice', 'Daniel')
  expect(wrapper.emitted('update')).toEqual([
    [{ syncedTts: { ...settings.synced.tts, voice: 'ash' } }],
    [{ deviceTts: { ...settings.device.tts, providerId: 'macos-say', model: '', voice: '' } }],
    [{ deviceTts: { ...device, voice: 'Daniel' } }]
  ])
})
