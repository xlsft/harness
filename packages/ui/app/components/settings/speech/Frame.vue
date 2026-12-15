<script setup lang="ts">
import { errorText } from '~/lib/error'

// Settings > Speech: dictation (speech to text) and "Read aloud" (text to speech), one block each
// (SettingsSpeechKind). A block picks the provider for all devices (the server's providers, synced) and for this
// device (an engine on this computer or the browser's own, never synced; it wins here), then its model, language
// or voice, and lists the providers: local engines with their downloadable models, the server's with their key
// (admins set it). Every change saves at once.
import type { LocalSpeechModelView, SpeechProvidersList, SpeechSettings, SpeechSettingsPatch } from '~/lib/speech/types'

const speechStore = useSpeechStore()
const list = ref<SpeechProvidersList>({ providers: [], serverError: '', canManageGlobal: false })
const settings = ref<SpeechSettings | null>(null)
const models = ref<LocalSpeechModelView[]>([])
const loading = ref<boolean>(true)
const error = ref<string>('')
let catalogRevision = 0

async function load() {
  const current = ++catalogRevision
  const previous = settings.value
  try {
    const [providers, preferences, local] = await Promise.all([speechStore.listProviders(), speechStore.getSettings(), speechStore.listLocalModels()])
    if (current !== catalogRevision) return
    list.value = providers
    models.value = local.models
    // An acknowledged edit can replace the preferences while the directory is still loading.
    if (settings.value === previous) settings.value = preferences
  } catch (e) {
    if (current === catalogRevision) error.value = errorText(e)
  } finally {
    if (current === catalogRevision) loading.value = false
  }
}
onMounted(load)

async function update(patch: SpeechSettingsPatch) {
  error.value = ''
  try {
    settings.value = await speechStore.updateSettings(patch)
  } catch (e) {
    error.value = errorText(e)
  }
}
</script>

<template>
  <div class="flex flex-col">
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
      :dismiss-label="tt('Dismiss')"
      @dismiss="error = ''"
    >
      {{ error }}
    </UiNotice>
    <p
      v-if="loading"
      class="m-0 py-4 text-[12.5px] text-muted"
    >
      {{ tt('Loading…') }}
    </p>
    <p
      v-else-if="list.serverError"
      class="m-0 mb-3 text-[12px] text-muted"
    >
      {{ tt('The server\'s providers are unavailable: {0}', [list.serverError]) }}
    </p>

    <template v-if="!loading && settings">
      <SettingsSpeechKind
        v-for="kind in (['stt', 'tts'] as const)"
        :key="kind"
        :kind="kind"
        :providers="list.providers.filter(p => p.kind === kind)"
        :settings="settings"
        :models="models"
        :can-manage-global="list.canManageGlobal"
        @update="update"
        @reload="load"
        @error="error = $event"
      />
    </template>
  </div>
</template>
