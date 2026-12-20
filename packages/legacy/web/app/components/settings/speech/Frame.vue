<script setup lang="ts">
import { errorText } from '~/lib/error'

import type { LocalSpeechModelView, SpeechProvidersList, SpeechSettings, SpeechSettingsPatch } from '~/lib/speech/types'

const props = defineProps<{ serverOnly?: boolean, kind: 'stt' | 'tts' }>()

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
    if (props.serverOnly) {
      const [providers, preferences] = await Promise.all([speechStore.listProviders(props.kind), speechStore.getSettings()])
      if (current !== catalogRevision) return
      list.value = providers
      if (settings.value === previous) settings.value = preferences
      return
    }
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
    <SettingsLoader v-if="loading" />
    <p
      v-else-if="list.serverError"
      class="m-0 mb-3 text-[12px] text-muted"
    >
      {{ tt('The server\'s providers are unavailable: {0}', [list.serverError]) }}
    </p>

    <template v-if="!loading && settings">
      <SettingsSpeechKind
        :key="kind"
        :server-only="serverOnly"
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
