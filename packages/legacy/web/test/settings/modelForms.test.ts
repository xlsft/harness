// @vitest-environment happy-dom
import SettingsScope from '~/components/settings/Scope.vue'
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import { createPinia, setActivePinia } from 'pinia'
import { useReadAloud } from '~/composables/speech/useReadAloud'
import { useSpeechStore } from '~/stores/speech.store'
import { markRaw } from 'vue'
import { useProvidersStore } from '~/stores/providers.store'
import { useSessionStore } from '~/stores/session.store'
import { useConnectionStore } from '~/stores/connection.store'
import { MockTransport } from '~~/test/fixtures/transport'
import SettingsImagesProviders from '~/components/settings/images/Providers.vue'
import SettingsProviderGroup from '~/components/settings/provider/Group.vue'
import SettingsModelsResults from '~/components/settings/models/Results.vue'
import SettingsModelsCard from '~/components/settings/models/Card.vue'
import SettingsModelsCredentials from '~/components/settings/models/Credentials.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import SettingsAddButton from '~/components/settings/AddButton.vue'
import SettingsProviderFilter from '~/components/settings/provider/Filter.vue'
import SettingsProviderTile from '~/components/settings/provider/Tile.vue'
import SettingsProviderEntry from '~/components/settings/provider/Entry.vue'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { type ComponentPublicInstance, computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SettingsModelsImageAdd from '~/components/settings/models/ImageAdd.vue'
import SettingsModelsImageRow from '~/components/settings/models/ImageRow.vue'
import SettingsModelsImageRoles from '~/components/settings/models/ImageRoles.vue'
import Images from '~/components/settings/models/Images.vue'
import Local from '~/components/settings/models/Local.vue'
import Kind from '~/components/settings/speech/Kind.vue'
import { MockImagesApi } from '~~/test/fixtures/settings/images'
import { MockSpeechApi } from '~~/test/fixtures/settings/speech'
import { tt } from '~~/modules/locales/runtime'
import SettingsProviderForm from '~/components/settings/provider/Form.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiSettingsSelect from '~~/modules/ui/components/layout/settings-select/SettingsSelect.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

const global = {
  components: { SettingsScope, SettingsProviderRemove, SettingsModelsResults, SettingsProviderTile, SettingsAddButton, SettingsAddDialog, SettingsProviderEntry, SettingsProviderFilter, SettingsModelsImageAdd, SettingsModelsImageRow, SettingsModelsImageRoles, SettingsProviderForm, UiButton, UiField, UiInput, UiSettingsSelect, UiSettingsToggle },
  mocks: { tt },
  stubs: {
    UiTabs: true,
    SettingsImagesProviders: { props: ['groups'], template: '<div><div v-for="group in groups" :key="group.key"><slot :group="group" /></div></div>' },
    UiModal: { template: '<div role="dialog"><slot /></div>' },
    UiSettingsSection: { template: '<section><slot name="actions" /><slot /></section>' },
    UiMenu: { template: '<div><slot name="trigger"/><slot/></div>' },
    UiMenuItem: { template: '<button><slot/></button>' },
    UiSettingsRow: true, UiIcon: true, UiIconButton: true, UiToggle: true, UiSelect: true, UiNotice: true,
    AppExternalLink: true, UiMonogram: true
  }
}
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  for (const [key, value] of Object.entries({
    tt, computed, onBeforeUnmount, onMounted, reactive, ref, watch,
    useDeviceStore: () => ({}), useProvidersStore: () => ({ discover: async () => [] }), useModelsStore: () => ({}),
    usePreferencesStore: () => ({}), useSessionStore: () => ({}), useAutoReadAloud: () => ref(false)
  })) vi.stubGlobal(key, value)
})

async function open(wrapper: VueWrapper, label: string) {
  await flushPromises()
  const click = (name: string) => wrapper.findAll('button').find(button => button.text() === name)!.trigger('click')
  if (label === 'Custom endpoint' || label === 'Add model') await click(label)
  else {
    await click('Add provider')
    if (label === 'Set key') await click('Groq')
    else await wrapper.get('[role=dialog] button').trigger('click')
  }
  if (label === 'Add model') await click('Add by model ID')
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

  await wrapper.get('[aria-label="Configure GPT Image"]').trigger('click')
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
  await click('Edit pricing')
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
  await wrapper.findAllComponents(SettingsAddButton).at(-1)!.trigger('click')
  await wrapper.findAll('button').find(button => button.text() === 'Add by model ID')!.trigger('click')
  expect(wrapper.get('form input').attributes('placeholder')).toBe('gemini-2.5-flash-image')
})

it('refreshes local providers once after a custom endpoint is added', async () => {
  const pending = Promise.withResolvers<undefined>()
  const add = vi.fn(() => pending.promise)
  const list = vi.fn(async () => ({ providers: [], disabledByPolicy: false }))
  vi.stubGlobal('useModelsStore', () => ({ list, add }))
  const form = await open(mount(Local, { global }), 'Custom endpoint')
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

function connectSpeech(speech: MockSpeechApi) {
  setActivePinia(createPinia())
  const transport = markRaw(new MockTransport())
  vi.spyOn(transport, 'speech').mockReturnValue(speech)
  useSessionStore().transport = transport
  vi.stubGlobal('useState', () => ref(''))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useReadAloud', useReadAloud)
  const store = useSpeechStore()
  vi.stubGlobal('useSpeechStore', () => Object.assign(speech, { progress: store.progress, installModel: store.installModel }))
}

async function mountDictationSettings(speech: MockSpeechApi) {
  connectSpeech(speech)
  const { providers } = await speech.listProviders('stt')
  const { models } = await speech.listLocalModels()
  return mount(Kind, {
    props: { providers, kind: 'stt', settings: await speech.getSettings(), models, canManageGlobal: true },
    global
  })
}

it('submits a speech provider key once and reloads after success', async () => {
  const speech = new MockSpeechApi()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof speech.setProviderKey>>>()
  const setProviderKey = vi.spyOn(speech, 'setProviderKey').mockReturnValueOnce(pending.promise)
  const wrapper = await mountDictationSettings(speech)
  const form = await open(wrapper, 'Set key')
  await form.get('input').setValue('token')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(setProviderKey).toHaveBeenCalledOnce()
  expect(wrapper.emitted('reload')).toBeUndefined()
  pending.resolve({ providers: [] })
  await flushPromises()
  expect(wrapper.emitted('reload')).toEqual([[]])
})

it('keeps speech credentials on failure and discards the draft when editing rights disappear', async () => {
  const speech = new MockSpeechApi()
  const save = vi.spyOn(speech, 'setProviderKey').mockRejectedValueOnce(new Error('[invalid_argument] Invalid key'))
  const wrapper = await mountDictationSettings(speech)
  const form = await open(wrapper, 'Set key')
  await form.get('input').setValue('  ')
  await form.trigger('submit')
  expect(save).not.toHaveBeenCalled()
  await form.get('input').setValue('  draft  ')
  await form.trigger('submit')
  await flushPromises()
  expect(save).toHaveBeenCalledExactlyOnceWith({ providerId: 'groq', apiKey: 'draft' })
  expect(wrapper.emitted('error')).toEqual([['Invalid key']])
  expect(wrapper.emitted('reload')).toBeUndefined()
  expect(form.get('input').element.value).toBe('  draft  ')
  await wrapper.setProps({ canManageGlobal: false })
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.setProps({ canManageGlobal: true })
  wrapper.getComponent(SettingsAddDialog).vm.$emit('close')
  await flushPromises()
  expect((await open(wrapper, 'Set key')).get('input').element.value).toBe('')
})

it('locks each speech model independently and clears progress after a failed download', async () => {
  const speech = new MockSpeechApi()
  const removal = Promise.withResolvers<Awaited<ReturnType<typeof speech.deleteSpeechModel>>>()
  const download = Promise.withResolvers<undefined>()
  const remove = vi.spyOn(speech, 'deleteSpeechModel').mockReturnValueOnce(removal.promise)
  vi.spyOn(speech, 'downloadModel').mockImplementationOnce((_id, progress) => {
    progress?.(1, 4)
    return { done: download.promise, cancel: vi.fn() }
  })
  const wrapper = await mountDictationSettings(speech)
  const button = (label: string) => wrapper.findAll('button').find(item => item.text() === label)!
  expect(wrapper.text()).not.toContain('Lessac')
  await wrapper.findAllComponents(SettingsProviderTile).find(row => row.props('name') === 'NVIDIA Parakeet')!.trigger('click')
  const deleteButton = button('Delete')
  await Promise.all([deleteButton.trigger('click'), deleteButton.trigger('click')])
  expect(remove).not.toHaveBeenCalled()
  await wrapper.get('[aria-label="Confirm name"]').setValue('Parakeet TDT 0.6B v3')
  await Promise.all([button('Confirm').trigger('click'), button('Confirm').trigger('click')])
  expect(remove).toHaveBeenCalledOnce()
  expect(deleteButton.element.disabled).toBe(true)
  await button('Download').trigger('click')
  expect(wrapper.text()).toContain('25%')
  download.reject(new Error('Offline'))
  await flushPromises()
  expect(wrapper.text()).not.toContain('25%')
  expect(wrapper.emitted('error')).toEqual([['Offline']])
  expect(wrapper.emitted('reload')).toBeUndefined()
  removal.resolve({ cancelledDownload: false })
  await flushPromises()
  expect(wrapper.emitted('reload')).toEqual([[]])
  expect(deleteButton.element.disabled).toBe(false)
})

async function mountChoiceSettings(speech: MockSpeechApi, kind: 'tts' | 'stt' = 'tts') {
  connectSpeech(speech)
  const { providers } = await speech.listProviders(kind)
  const settings = await speech.getSettings()
  const wrapper = mount(Kind, {
    props: { providers, kind, settings, models: [], canManageGlobal: false },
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

it('preserves dictation language and sends only dictation fields on provider changes', async () => {
  const { wrapper, settings } = await mountChoiceSettings(new MockSpeechApi(), 'stt')
  const stt = { ...settings.synced.stt, language: 'fr' }
  await wrapper.setProps({ settings: { ...settings, synced: { ...settings.synced, stt }, stt } })
  wrapper.getComponent<ComponentPublicInstance>('[aria-label="Provider for all devices"]').vm.$emit('update:modelValue', 'groq')
  expect(wrapper.emitted('update')).toEqual([[{ syncedStt: { providerId: 'groq', model: '', language: 'fr' } }]])
  expect(stt.providerId).toBe('openai')
})

it('changes automatic reading locally without updating the speech provider', async () => {
  const autoRead = ref(false)
  vi.stubGlobal('useAutoReadAloud', () => autoRead)
  const { wrapper } = await mountChoiceSettings(new MockSpeechApi())
  await wrapper.get('[aria-label="Read answers automatically"]').trigger('click')
  expect(autoRead.value).toBe(true)
  expect(wrapper.emitted('update')).toBeUndefined()
})

it('ignores a voice list returned after switching back to another provider', async () => {
  const speech = new MockSpeechApi()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof speech.listVoices>>>()
  const list = vi.spyOn(speech, 'listVoices').mockReturnValueOnce(delayed.promise)
  const { wrapper, settings, providers } = await mountChoiceSettings(speech)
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
  const { wrapper, settings } = await mountChoiceSettings(new MockSpeechApi())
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
  const { wrapper } = await mountChoiceSettings(speech)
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

it('keeps one voice discovery request across speed and voice edits on the same model', async () => {
  const speech = new MockSpeechApi()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof speech.listVoices>>>()
  const list = vi.spyOn(speech, 'listVoices').mockReturnValue(delayed.promise)
  const { wrapper, settings, providers } = await mountChoiceSettings(speech)
  const remote = providers.find(item => item.listsVoices)!
  const tts = { ...settings.tts, providerId: remote.id }
  await wrapper.setProps({ settings: { ...settings, tts } })
  await wrapper.setProps({ settings: { ...settings, tts: { ...tts, speed: 1.5 } } })
  await wrapper.setProps({ settings: { ...settings, tts: { ...tts, voice: 'other' } } })
  expect(list).toHaveBeenCalledExactlyOnceWith(remote.id, tts.model)
  delayed.resolve(remote.voices)
  await flushPromises()
  await wrapper.setProps({ settings: { ...settings, tts: { ...tts, model: 'changed' } } })
  expect(list).toHaveBeenCalledTimes(2)
  expect(list).toHaveBeenLastCalledWith(remote.id, 'changed')
})

it('keeps unavailable speech selections in their own scope and edits the effective local choice', async () => {
  const { wrapper, settings } = await mountChoiceSettings(new MockSpeechApi(), 'stt')
  const syncedStt = { ...settings.synced.stt, providerId: 'groq', model: 'whisper-large-v3-turbo' }
  const deviceStt = { providerId: 'whisper', model: 'base', language: 'en' }
  await wrapper.setProps({
    settings: { ...settings, synced: { ...settings.synced, stt: syncedStt }, device: { ...settings.device, stt: deviceStt }, stt: deviceStt }
  })
  const field = (label: string) => wrapper.getComponent<ComponentPublicInstance>(`[aria-label="${label}"]`)
  const options = (label: string) => field(label).props('options').map((option: { value: string }) => option.value)
  expect(options('Provider for all devices')).toEqual(['', 'openai', 'groq'])
  expect(options('Provider on this device')).toContain('whisper')
  expect(options('Provider on this device')).not.toContain('groq')
  expect(options('Model')).toEqual(['', 'base'])
  field('Language').vm.$emit('update:modelValue', 'de')
  field('Provider for all devices').vm.$emit('update:modelValue', 'openai')
  field('Provider on this device').vm.$emit('update:modelValue', '')
  expect(wrapper.emitted('update')).toEqual([
    [{ deviceStt: { ...deviceStt, language: 'de' } }],
    [{ syncedStt: { ...syncedStt, providerId: 'openai', model: '' } }],
    [{ deviceStt: { ...deviceStt, providerId: '', model: '' } }]
  ])
  expect(deviceStt).toEqual({ providerId: 'whisper', model: 'base', language: 'en' })
})

it('shows catalog download progress before live updates without locking other speech rows', async () => {
  const speech = new MockSpeechApi()
  const models = await speech.listLocalModels()
  const downloading = models.models.find(model => model.kind === 'stt' && !model.installed)!
  downloading.downloading = true
  vi.spyOn(speech, 'listLocalModels').mockResolvedValue(models)
  const wrapper = await mountDictationSettings(speech)
  await wrapper.getComponent(SettingsProviderTile).trigger('click')
  const row = wrapper.findAll('li').find(item => item.text().includes(downloading.name))!
  expect(row.text()).toContain('0%')
  expect(row.find('button').exists()).toBe(false)
  wrapper.getComponent(SettingsAddDialog).vm.$emit('close')
  await flushPromises()
  await wrapper.getComponent(SettingsAddButton).trigger('click')
  await wrapper.findAll('button').find(button => button.text() === 'Whisper')!.trigger('click')
  expect(wrapper.findAll('button').some(button => button.text() === 'Download' && !button.element.disabled)).toBe(true)
})

it('opens the built-in macOS voice provider from the connected list', async () => {
  const { wrapper } = await mountChoiceSettings(new MockSpeechApi())
  const voices = wrapper.findAllComponents(SettingsProviderTile).find(row => row.props('name') === 'macOS voices')!
  await voices.trigger('click')
  expect(wrapper.get('[role=dialog] h2').text()).toBe('macOS voices')
  expect(wrapper.get('[role=dialog]').text()).toContain('Use on this device')
})

it('opens only image connections and manages models and keys inside the same provider', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport())
  const api = session.transport.providers()
  const image = await api.create({ scope: 'global', name: 'OpenAI', type: 'openai-images', group: 'image', baseUrl: 'https://example.org/v1', apiKey: 'first' })
  const addCredential = vi.spyOn(api, 'addCredential')
  vi.stubGlobal('useProvidersStore', useProvidersStore)
  vi.stubGlobal('useConnectionStore', useConnectionStore)
  const images = new MockImagesApi()
  const catalog = await images.settings()
  catalog.providers[0]!.id = image.id
  catalog.models[0]!.providerId = image.id
  vi.spyOn(images, 'settings').mockResolvedValue(catalog)
  vi.stubGlobal('useImagesStore', () => images)
  const wrapper = mount(Images, {
    props: { serverOnly: true },
    global: {
      ...global,
      components: { ...global.components, SettingsImagesProviders, SettingsProviderGroup, SettingsModelsCard, SettingsModelsCredentials },
      stubs: { ...global.stubs, SettingsImagesProviders: false, SettingsModelsCustom: true, SettingsProviderRemove: true, SettingsLoader: true, UiMenu: true }
    }
  })
  await flushPromises()
  expect(wrapper.findAllComponents(SettingsProviderTile).map(row => row.props('name'))).toEqual(['OpenAI'])
  expect(wrapper.text()).not.toContain('GPT Image')
  await wrapper.get('[aria-haspopup="dialog"]').trigger('click')
  expect(wrapper.get('[role=dialog]').text()).toContain('GPT Image')
  await wrapper.getComponent(SettingsModelsCard).getComponent(SettingsAddButton).trigger('click')
  await wrapper.findAll('button').find(button => button.text() === 'Add by model ID')!.trigger('click')
  expect(wrapper.get('form input').attributes('placeholder')).toBe('gpt-image-1')
  await wrapper.findAll('button').find(button => button.text() === 'Back to models')!.trigger('click')
  await wrapper.get('[aria-label="API keys"]').trigger('click')
  await wrapper.findAll('button').find(button => button.text() === 'Add key')!.trigger('click')
  await wrapper.get('input[type=password]').setValue('second')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(addCredential).toHaveBeenCalledWith(image.id, 'second', '')
})
