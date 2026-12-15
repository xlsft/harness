<script setup lang="ts">
// One block of Settings > Speech: dictation (stt) or Read aloud (tts). The choice for all devices (the server's
// providers, synced) and for this device (an engine on this computer or the browser's own; it wins here), the
// model and language or voice and speed of the provider in effect, then the providers: engines on this computer
// with their models to download, the server's with their key (admins).
import { createSpeechPlayer } from '~/lib/speech/player'
import { useSpeechProviders } from '~/composables/settings/useSpeechProviders'
import { errorText } from '~/lib/error'
import type { UiSelectOption } from '~~/modules/ui/types'
import { BROWSER_SPEECH_PROVIDER, type LocalSpeechModelView, type SpeechKindName, type SpeechProviderView, type SpeechSettings, type SpeechSettingsPatch, type SttChoice, type TtsChoice } from '~/lib/speech/types'

const speechStore = useSpeechStore()
const props = defineProps<{
  kind: SpeechKindName
  providers: SpeechProviderView[]
  settings: SpeechSettings
  models: LocalSpeechModelView[]
  canManageGlobal: boolean
}>()
const emit = defineEmits<{ update: [patch: SpeechSettingsPatch], reload: [], error: [message: string] }>()

const stt = computed(() => props.kind === 'stt')
const autoRead = useAutoReadAloud()
const { local, global, providerRows, draft, keys, models: modelActions, pending, progress } = useSpeechProviders(props, emit)
// The browser's own speech: synthesis everywhere, recognition only where the WebView has it (not WebKit).
const browserOk = computed(() => import.meta.client && (stt.value
  ? 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window
  : 'speechSynthesis' in window))

const synced = computed(() => (stt.value ? props.settings.synced.stt : props.settings.synced.tts) as SttChoice & TtsChoice)
const device = computed(() => (stt.value ? props.settings.device.stt : props.settings.device.tts) as SttChoice & TtsChoice)
const effective = computed(() => (stt.value ? props.settings.stt : props.settings.tts) as SttChoice & TtsChoice)
const provider = computed(() => props.providers.find(p => p.id === effective.value.providerId))
// Edits of the model, language, voice and speed go to the part that is in effect here.
const owner = computed<'device' | 'synced'>(() => device.value.providerId ? 'device' : 'synced')

function patch(part: 'device' | 'synced', choice: Partial<SttChoice & TtsChoice>) {
  const base = part === 'device' ? device.value : synced.value
  const next = { ...base, ...choice }
  const value = stt.value
    ? { providerId: next.providerId, model: next.model, language: next.language ?? '' }
    : { providerId: next.providerId, model: next.model, voice: next.voice ?? '', speed: next.speed ?? 1 }
  const key = `${part}${stt.value ? 'Stt' : 'Tts'}` as keyof SpeechSettingsPatch
  emit('update', { [key]: value } as SpeechSettingsPatch)
}
// A new provider starts from its defaults.
const pick = (part: 'device' | 'synced', providerId: string) => patch(part, { providerId, model: '', voice: '' })

const deviceOptions = computed<UiSelectOption[]>(() => [
  { value: '', label: tt('Same as all devices') },
  ...(browserOk.value ? [{ value: BROWSER_SPEECH_PROVIDER, label: stt.value ? tt('Browser dictation') : tt('Browser voice'), hint: 'built in' }] : []),
  ...local.value.filter(p => p.available || p.id === device.value.providerId).map(p => ({ value: p.id, label: p.name, hint: 'on this computer' }))
])
const syncedOptions = computed<UiSelectOption[]>(() => [
  { value: '', label: tt('None') },
  ...global.value.filter(p => p.available || p.id === synced.value.providerId).map(p => ({ value: p.id, label: p.name }))
])
const modelOptions = computed<UiSelectOption[]>(() => [
  { value: '', label: tt('Default'), hint: provider.value?.defaultModel },
  // Only what is usable: a local model once downloaded.
  ...(provider.value?.models ?? []).filter(m => provider.value?.location !== 'local' || m.installed || m.id === effective.value.model).map(m => ({ value: m.id, label: m.name }))
])

const LANGUAGES: UiSelectOption[] = [
  { value: '', label: tt('Detect') },
  ...[['en', 'English'], ['ru', 'Russian'], ['uk', 'Ukrainian'], ['de', 'German'], ['fr', 'French'], ['es', 'Spanish'], ['it', 'Italian'], ['pt', 'Portuguese'], ['pl', 'Polish'], ['tr', 'Turkish'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean']]
    .map(([value, label]) => ({ value: value!, label: label! }))
]
const SPEEDS: UiSelectOption[] = ['0.75', '1', '1.25', '1.5', '2'].map(v => ({ value: v, label: `${v}×` }))

// Voices: the provider's own list when it has one (fetched), else the ones it came with.
const voices = ref<UiSelectOption[]>([])
watch(() => [provider.value?.id, effective.value.model], async (_, __, onCleanup) => {
  const p = provider.value
  if (stt.value || !p) return (voices.value = [])
  const toOption = (v: { id: string, name: string, language: string, installed: boolean }) =>
    ({ value: v.id, label: v.name, hint: v.language })
  // Local voices once downloaded.
  const usable = (v: { id: string, installed: boolean }) => p.location !== 'local' || v.installed || v.id === effective.value.voice
  const options = (items: SpeechProviderView['voices']) => [
    { value: '', label: tt('Default'), hint: p.defaultVoice }, ...items.filter(usable).map(toOption)
  ]
  voices.value = options(p.voices)
  if (!p.listsVoices) return
  let active = true
  onCleanup(() => {
    active = false
  })
  try {
    const result = await speechStore.listVoices(p.id, effective.value.model || undefined)
    if (active) voices.value = options(result)
  } catch {
    // The provider's bundled voices remain available when discovery fails.
    return
  }
}, { immediate: true })

type ChoiceField = {
  key: 'synced' | 'device' | 'model' | 'language' | 'voice' | 'speed'
  label: string
  description?: string
  ariaLabel?: string
  value: string
  options: UiSelectOption[]
  disabled?: boolean
}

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
    value: effective.value.model, options: modelOptions.value
  })
  if (stt.value && active.supportsLanguage) rows.push({
    key: 'language', label: tt('Language'), description: tt('A hint for recognition; Detect works it out from the audio.'),
    value: effective.value.language, options: LANGUAGES
  })
  if (!stt.value && voices.value.length > 1) rows.push({
    key: 'voice', label: tt('Voice'), value: effective.value.voice, options: voices.value
  })
  if (!stt.value) rows.push({
    key: 'speed', label: tt('Speed'), value: String(effective.value.speed || 1), options: SPEEDS, disabled: !active.supportsSpeed
  })
  return rows
})

function select(key: ChoiceField['key'], value: string) {
  if (key === 'device' || key === 'synced') return pick(key, value)
  if (key === 'speed') return patch(owner.value, { speed: Number(value) })
  patch(owner.value, { [key]: value })
}

const SPEECH_PREVIEW_TEXT = 'This is how answers will sound when read aloud.'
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

const mb = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`
</script>

<template>
  <UiSettingsSection
    class="mb-8"
    :title="stt ? tt('Speech to text') : tt('Text to speech')"
    :description="stt ? tt('Turns what you say into a message in the composer.') : tt('Reads answers aloud from the speaker button under them.')"
  >
    <UiSettingsSelect
      v-for="field in fields"
      :key="field.key"
      wide
      :label="field.label"
      :description="field.description"
      :model-value="field.value"
      :options="field.options"
      :disabled="field.disabled"
      :select-label="field.ariaLabel"
      @update:model-value="select(field.key, $event)"
    >
      <template
        v-if="field.key === 'speed' && provider"
        #actions
      >
        <UiButton
          size="md"
          :disabled="!provider.available"
          @click="preview"
        >
          <UiIcon
            :name="previewing ? 'stop' : 'speaker'"
            :size="13"
          />{{ previewing ? tt('Stop') : tt('Preview') }}
        </UiButton>
      </template>
    </UiSettingsSelect>

    <UiSettingsToggle
      v-if="!stt"
      v-model="autoRead"
      :label="tt('Read answers automatically')"
      :description="tt('Each new answer is read aloud when it finishes. This device only.')"
    />

    <div class="mt-3 overflow-hidden border border-default">
      <div
        v-for="{ provider: p, models: localModels } in providerRows"
        :key="p.id"
        class="flex flex-col border-t border-default first:border-t-0"
      >
        <div class="flex items-center gap-3 px-3 py-2.5">
          <UiMonogram
            :text="p.icon"
            :dim="!p.available"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 text-[12.5px] text-strong">
              {{ p.name }}
              <span class="text-[11px] text-muted">{{ p.location === 'local' ? 'this computer' : 'server' }}</span>
              <span
                class="text-[11px]"
                :class="p.available ? 'text-ok' : 'text-muted'"
              >{{ p.available ? 'ready' : p.location === 'global' ? 'not set up' : 'not installed' }}</span>
            </span>
            <span class="truncate text-[11.5px] text-muted">{{ p.description }}</span>
            <span
              v-if="!p.available && p.unavailableReason && !(p.location === 'global' && !p.keySet && canManageGlobal)"
              class="text-[11.5px] text-muted"
            >{{ p.unavailableReason }}</span>
          </span>
          <AppExternalLink
            v-if="p.docsUrl"
            :href="p.docsUrl"
            class="max-sm:hidden"
          >
            {{ tt('Docs') }}
          </AppExternalLink>
          <template v-if="p.location === 'global' && canManageGlobal">
            <UiButton
              v-if="p.keySet"
              size="sm"
              tone="danger"
              :disabled="pending.keys.has(p.id)"
              @click="keys.clear(p.id)"
            >
              {{ tt('Remove key') }}
            </UiButton>
            <UiButton
              v-else-if="draft?.id !== p.id"
              size="sm"
              @click="draft = { id: p.id, key: '' }"
            >
              {{ tt('Set key') }}
            </UiButton>
          </template>
        </div>

        <SettingsProviderForm
          v-if="draft && draft.id === p.id && canManageGlobal && !p.keySet"
          :shared="false"
          :can-share="false"
          :busy="pending.keys.has(p.id)"
          :ready="!!draft.key.trim()"
          :action="tt('Save')"
          @submit="keys.save"
          @cancel="draft = undefined"
        >
          <UiField
            v-model="draft.key"
            type="password"
            autocomplete="off"
            :label="tt('New API key for {0}', [p.name])"
            :placeholder="tt('New API key')"
            :disabled="pending.keys.has(p.id)"
          />
        </SettingsProviderForm>
        <p
          v-if="p.location === 'global' && p.keySet && p.keyHint"
          class="m-0 px-3 pb-2.5 pl-[52px] text-[11.5px] text-muted"
        >
          {{ tt('Key {0}', [p.keyHint]) }}
        </p>

        <ul
          v-if="localModels.length"
          class="m-0 flex list-none flex-col border-t border-default p-0"
        >
          <li
            v-for="m in localModels"
            :key="m.id"
            class="flex items-center gap-3 py-2 pr-3 pl-[52px] text-[12px]"
          >
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-strong">
                {{ m.name }}
                <span
                  v-if="m.recommended"
                  class="text-[11px] text-accent"
                >{{ tt('recommended') }}</span>
              </span>
              <span class="truncate text-[11.5px] text-muted">{{ [mb(m.sizeBytes), m.languages.slice(0, 4).join(', '), m.description].filter(Boolean).join(' · ') }}</span>
            </span>
            <span
              v-if="progress.has(m.id) || m.downloading"
              class="flex w-[110px] shrink-0 items-center gap-2 text-[11px] text-muted tabular-nums"
            >
              <span class="h-1 flex-1 bg-raised">
                <span
                  class="block h-full bg-accent"
                  :style="{ width: `${progress.get(m.id) ?? 0}%` }"
                />
              </span>{{ progress.get(m.id) ?? 0 }}%
            </span>
            <UiButton
              v-else-if="m.installed"
              size="sm"
              tone="danger"
              :disabled="pending.models.has(m.id)"
              @click="modelActions.remove(m.id)"
            >
              {{ tt('Delete') }}
            </UiButton>
            <UiButton
              v-else
              size="sm"
              :disabled="m.unsupported || pending.models.has(m.id)"
              :title="m.unsupported ? tt('Not available for this computer') : undefined"
              @click="modelActions.download(m.id)"
            >
              {{ tt('Download') }}
            </UiButton>
          </li>
        </ul>
      </div>
      <p
        v-if="!providerRows.length"
        class="m-0 px-3 py-3 text-[12px] text-muted"
      >
        {{ tt('No providers.') }}
      </p>
    </div>
  </UiSettingsSection>
</template>
