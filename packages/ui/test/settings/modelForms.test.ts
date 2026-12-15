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
import SettingsProviderForm from '~/components/settings/provider/Form.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiSettingsSelect from '~~/modules/ui/components/layout/settings-select/SettingsSelect.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

const global = {
  components: { SettingsAddRow, SettingsModelsImageRoles, SettingsProviderForm, UiButton, UiField, UiInput, UiSettingsSelect, UiSettingsToggle },
  mocks: { tt },
  stubs: {
    UiSettingsSection: { template: '<section><slot /></section>' },
    UiSettingsRow: true, UiIcon: true, UiIconButton: true, UiToggle: true, UiSelect: true, UiNotice: true,
    AppExternalLink: true, UiMonogram: true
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

it('keeps image creation and price updates distinct, including omitted and zero prices', async () => {
  const images = new MockImagesApi()
  const add = vi.spyOn(images, 'add')
  const update = vi.spyOn(images, 'update').mockRejectedValueOnce(new Error('denied'))
  vi.stubGlobal('useImagesStore', () => images)
  const wrapper = mount(Images, { props: { serverOnly: true }, global })
  const form = await open(wrapper, 'Add model')
  const inputs = form.findAll('input')
  expect(inputs.map(field => field.element.required)).toEqual([true, false, false])
  expect(inputs[0]!.attributes('placeholder')).toBe('gpt-image-1')
  await inputs[0]!.setValue('second')
  await inputs[1]!.setValue('Second')
  await form.trigger('submit')
  await flushPromises()
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ name: 'Second', upstreamModel: 'second', pricing: undefined }))

  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Price')
  const prices = wrapper.findAll<HTMLInputElement>('input[inputmode=decimal]')
  expect(prices.map(input => input.element.value)).toEqual(['0', '5', '40'])
  await prices[0]!.setValue('0.25')
  await prices[1]!.setValue('')
  await prices[2]!.setValue('0')
  await click('Save price')
  await flushPromises()
  expect(prices[0]!.element.value).toBe('0.25')
  await click('Save price')
  await flushPromises()
  expect(update).toHaveBeenLastCalledWith('gpt-image', { pricing: { perImage: 0.25, input: 0, output: 0 } })
  expect(wrapper.find('input[inputmode=decimal]').exists()).toBe(false)
  await wrapper.findAll('button').filter(button => button.text() === 'Add model').at(-1)!.trigger('click')
  expect(wrapper.get('form input').attributes('placeholder')).toBe('gemini-2.5-flash-image')
})

it('refreshes local providers once after a custom endpoint is added', async () => {
  const pending = Promise.withResolvers<undefined>()
  const add = vi.fn(() => pending.promise)
  const list = vi.fn(async () => ({ providers: [], disabledByPolicy: false }))
  vi.stubGlobal('useModelsStore', () => ({ list, add }))
  const form = await open(mount(Local, { global }), 'Add')
  expect(form.get('button[type=submit]').attributes('disabled')).toBeDefined()
  expect(form.find('ui-toggle-stub').exists()).toBe(false)
  await form.get('input[aria-label="Name"]').setValue(' Home ')
  await form.get('input[aria-label="API key"]').setValue(' secret ')
  await form.get('input[aria-label="Base URL"]').setValue('http://localhost:8000')
  await form.trigger('submit')
  await form.trigger('submit')
  pending.resolve(undefined)
  await flushPromises()
  expect(add).toHaveBeenCalledExactlyOnceWith({ kind: 'custom', name: 'Home', baseUrl: 'http://localhost:8000', apiKey: 'secret' })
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
  choose('Speed', '1.25')
  choose('Voice', 'ash')
  choose('Provider on this device', 'macos-say')
  const device = { providerId: 'macos-say', model: '', voice: 'Samantha', speed: 1.5 }
  await wrapper.setProps({ settings: { ...settings, device: { ...settings.device, tts: device }, tts: device } })
  choose('Voice', 'Daniel')
  expect(wrapper.emitted('update')).toEqual([
    [{ syncedTts: { ...settings.synced.tts, speed: 1.25 } }],
    [{ syncedTts: { ...settings.synced.tts, voice: 'ash' } }],
    [{ deviceTts: { ...settings.device.tts, providerId: 'macos-say', model: '', voice: '' } }],
    [{ deviceTts: { ...device, voice: 'Daniel' } }]
  ])
})

async function setupPreview() {
  const speech = new MockSpeechApi()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof speech.synthesize>['done']>>()
  const cancel = vi.fn()
  vi.spyOn(speech, 'synthesize').mockReturnValue({ done: pending.promise, cancel })
  const play = vi.fn()
  const pause = vi.fn()
  const players: { onended?: () => void, onerror?: () => void }[] = []
  vi.stubGlobal('Audio', class {
    play = play
    pause = pause
    onended?: () => void
    onerror?: () => void

    constructor() {
      players.push(this)
    }
  })
  const create = vi.fn(() => 'blob:preview')
  const revoke = vi.fn()
  vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke })
  const { wrapper } = await mountVoiceSettings(speech)
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Preview')
  async function finish() {
    pending.resolve({ audio: new Blob(), mimeType: 'audio/wav', characters: 1 })
    await flushPromises()
  }
  return { wrapper, click, play, pause, create, revoke, players, cancel, finish }
}

it.each(['stop', 'unmount'])('discards a late voice preview after %s', async (action) => {
  const { wrapper, click, play, create, cancel, finish } = await setupPreview()
  if (action === 'stop') await click('Stop')
  else wrapper.unmount()
  await finish()
  expect(play).not.toHaveBeenCalled()
  expect(create).not.toHaveBeenCalled()
  expect(cancel).toHaveBeenCalledOnce()
  expect(wrapper.emitted('error')).toBeUndefined()
})

it.each(['stop', 'unmount', 'ended', 'error', 'rejected'])('releases the voice preview URL once on %s', async (action) => {
  const { wrapper, click, play, pause, revoke, players, finish } = await setupPreview()
  if (action === 'rejected') play.mockRejectedValueOnce(new Error('blocked'))
  await finish()
  if (action === 'stop') await click('Stop')
  if (action === 'unmount') wrapper.unmount()
  if (action === 'ended') players[0]!.onended!()
  if (action === 'error') players[0]!.onerror!()
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview')
  expect(pause).toHaveBeenCalledOnce()
  if (action === 'rejected') expect(wrapper.emitted('error')).toEqual([['blocked']])
  players[0]!.onended!()
  expect(revoke).toHaveBeenCalledOnce()
})
