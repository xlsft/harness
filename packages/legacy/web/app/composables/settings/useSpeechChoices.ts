import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import { createSpeechPlayer } from '~/lib/speech/player'
import { BROWSER_SPEECH_PROVIDER, type SpeechKindName, type SpeechModelView, type SpeechProviderView, type SpeechSettings, type SpeechSettingsPatch, type SpeechVoiceView } from '~/lib/speech/types'
import { tt } from '~~/modules/locales/runtime'
import type { useSpeechProviders } from './useSpeechProviders'
import type { UiSelectOption } from '~~/modules/ui/types'

type ChoiceField = {
  key: 'synced' | 'device' | 'model' | 'language' | 'voice' | 'speed'
  label: string
  description?: string
  ariaLabel?: string
  value: string
  options: UiSelectOption[]
  disabled?: boolean
}

const LANGUAGES: UiSelectOption[] = [
  { value: '', label: tt('Detect') },
  ...[['en', 'English'], ['ru', 'Russian'], ['uk', 'Ukrainian'], ['de', 'German'], ['fr', 'French'], ['es', 'Spanish'], ['it', 'Italian'], ['pt', 'Portuguese'], ['pl', 'Polish'], ['tr', 'Turkish'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean']]
    .map(([value, label]) => ({ value: value!, label: label! }))
]
const SPEEDS: UiSelectOption[] = ['0.75', '1', '1.25', '1.5', '2'].map(v => ({ value: v, label: `${v}×` }))

const SPEECH_PREVIEW_TEXT = 'This is how answers will sound when read aloud.'

function providerOptions(providers: SpeechProviderView[], selected: string) {
  return providers.filter(p => p.available || p.id === selected)
    .map(p => ({ value: p.id, label: p.name, hint: p.location === 'local' ? 'on this computer' : undefined }))
}

function installedOptions(provider: SpeechProviderView, items: (SpeechModelView | SpeechVoiceView)[], selected: string, fallback: string): UiSelectOption[] {
  return [
    { value: '', label: tt('Default'), hint: fallback },
    ...items.filter(item => provider.location !== 'local' || item.installed || item.id === selected)
      .map(item => ({ value: item.id, label: item.name, hint: 'language' in item ? item.language : undefined }))
  ]
}

/**
 * Derive the controls for one speech direction and send edits to the selected scope.
 * @param props Speech settings and the current provider catalog for this direction.
 * @param groups Provider lists shared with the management rows, in catalog order.
 * @param emit Persist a complete choice or display a preview failure.
 * @returns Fields, selection actions and playback for the active provider.
 */
export function useSpeechChoices(props: {
  kind: SpeechKindName
  providers: SpeechProviderView[]
  settings: SpeechSettings
}, groups: ReturnType<typeof useSpeechProviders>['groups'], emit: {
  (event: 'update', patch: SpeechSettingsPatch): void
  (event: 'error', message: string): void
}) {
  const speechStore = useSpeechStore()
  const stt = computed<boolean>(() => props.kind === 'stt')
  const synced = computed(() => props.settings.synced[props.kind])
  const device = computed(() => props.settings.device[props.kind])
  const effective = computed(() => props.settings[props.kind])
  const provider = computed(() => props.providers.find(p => p.id === effective.value.providerId))
  const browserOk = computed<boolean>(() => import.meta.client && (stt.value
    ? 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window
    : 'speechSynthesis' in window))

  function select(key: ChoiceField['key'], value: string) {
    const picking = key === 'device' || key === 'synced'
    const owner = device.value.providerId ? 'device' : 'synced'
    const scope = picking ? key : owner
    // A patch replaces one complete choice. Provider changes reset only provider-specific fields.
    const next = { ...props.settings[scope][props.kind] }
    if (picking) {
      next.providerId = value
      next.model = ''
      if ('voice' in next) next.voice = ''
    } else if (key === 'model') next.model = value
    else if (key === 'language' && 'language' in next) next.language = value
    else if (key === 'voice' && 'voice' in next) next.voice = value
    else if (key === 'speed' && 'speed' in next) next.speed = Number(value)
    else return

    if ('language' in next) emit('update', scope === 'device' ? { deviceStt: next } : { syncedStt: next })
    else emit('update', scope === 'device' ? { deviceTts: next } : { syncedTts: next })
  }

  const discovered = shallowRef<SpeechVoiceView[]>()
  watch([provider, () => effective.value.model], async ([active, model], _, cleanup) => {
    discovered.value = undefined
    if (stt.value || !active?.listsVoices) return
    let current = true
    cleanup(() => {
      current = false
    })
    try {
      const result = await speechStore.listVoices(active.id, model || undefined)
      if (current) discovered.value = result
    } catch {
      // Bundled voices remain usable when the provider cannot be reached.
    }
  }, { immediate: true })

  const deviceOptions = computed<UiSelectOption[]>(() => [
    { value: '', label: tt('Same as all devices') },
    ...(browserOk.value ? [{ value: BROWSER_SPEECH_PROVIDER, label: stt.value ? tt('Browser dictation') : tt('Browser voice'), hint: 'built in' }] : []),
    ...providerOptions(groups.value.local, device.value.providerId)
  ])
  const syncedOptions = computed<UiSelectOption[]>(() => [
    { value: '', label: tt('None') },
    ...providerOptions(groups.value.global, synced.value.providerId)
  ])
  const fields = computed<ChoiceField[]>(() => {
    const rows: ChoiceField[] = [
      {
        key: 'synced', label: tt('All devices'), ariaLabel: tt('Provider for all devices'),
        description: props.settings.syncedAvailable ? tt('One of the server\'s providers, the same on every device.') : tt('Needs a connection to the server.'),
        value: synced.value.providerId, options: syncedOptions.value, disabled: !props.settings.syncedAvailable
      },
      {
        key: 'device', label: tt('This device'), ariaLabel: tt('Provider on this device'),
        description: tt('Runs on this computer and wins over the choice for all devices here. Never synced.'),
        value: device.value.providerId, options: deviceOptions.value
      }
    ]
    const active = provider.value
    if (!active) return rows
    if (active.models.length) rows.push({
      key: 'model', label: tt('Model'), description: tt('Of {0}.', [active.name]),
      value: effective.value.model, options: installedOptions(active, active.models, effective.value.model, active.defaultModel)
    })
    if (stt.value) {
      if (active.supportsLanguage) rows.push({
        key: 'language', label: tt('Language'), description: tt('A hint for recognition; Detect works it out from the audio.'),
        value: props.settings.stt.language, options: LANGUAGES
      })
      return rows
    }
    const { voice, speed } = props.settings.tts
    const options = installedOptions(active, discovered.value ?? active.voices, voice, active.defaultVoice)
    if (options.length > 1) rows.push({ key: 'voice', label: tt('Voice'), value: voice, options })
    rows.push({
      key: 'speed', label: tt('Speed'), value: String(speed || 1), options: SPEEDS, disabled: !active.supportsSpeed
    })
    return rows
  })

  const previewing = ref<boolean>(false)
  const player = createSpeechPlayer()
  async function preview() {
    if (previewing.value) {
      player.stop()
      previewing.value = false
      return
    }
    previewing.value = true
    try {
      if (effective.value.providerId === BROWSER_SPEECH_PROVIDER) {
        void useReadAloud().toggle('speech-preview', SPEECH_PREVIEW_TEXT)
        previewing.value = false
        return
      }
      const handle = speechStore.synthesize(SPEECH_PREVIEW_TEXT, { plainText: true })
      await player.play(handle, () => {
        previewing.value = false
      })
    } catch (e) {
      previewing.value = false
      emit('error', errorText(e))
    }
  }
  onBeforeUnmount(player.stop)

  return { stt, provider, fields, select, preview, previewing }
}
