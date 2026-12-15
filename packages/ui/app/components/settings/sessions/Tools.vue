<script setup lang="ts">
import { errorText } from '~/lib/error'
import type { UserPreferences } from '~~/modules/rpc/runtime/types'

const preferences = usePreferencesStore()
const TOOLS = [
  {
    title: tt('Language servers'),
    description: tt('Saved to your account on the server, so it applies on every machine.'),
    rows: [
      { key: 'lspEnabled', label: tt('Language server tool'), desc: tt('The agent can ask language servers installed on this machine for definitions, references and types. Off also stops the errors below.') },
      { key: 'lspDiagnostics', label: tt('Errors after edits'), desc: tt('After an edit, a language server that is already running tells the agent about new errors.') },
      { key: 'lspDiagnosticsStartServer', label: tt('Start a server for an edit'), desc: tt('Edits start the language server of the file if none runs yet, in trusted folders.') }
    ]
  },
  {
    title: tt('Editor'),
    description: tt('Applies while an editor extension is attached to the session. Saved to your account on the server, so it applies on every machine.'),
    rows: [
      { key: 'ideDiffs', label: tt('Prompts open a diff'), desc: tt('When an edit would ask for permission, its change also opens in your editor\'s diff, where you can accept or reject it.') },
      { key: 'ideReviewAllEdits', label: tt('Review every edit first'), desc: tt('Edits the permission mode would allow wait for an answer in your editor\'s diff too. A rule that denies still denies.') }
    ]
  }
] as const

type Tool = typeof TOOLS[number]['rows'][number]['key']

const form = ref<Pick<UserPreferences, Tool>>({
  lspEnabled: true,
  lspDiagnostics: true,
  lspDiagnosticsStartServer: false,
  ideDiffs: true,
  ideReviewAllEdits: false
})
const state = ref<{ loaded?: boolean, error?: string, errors: Record<number, string | undefined>, pending: Partial<Record<Tool, boolean>> }>({
  errors: {},
  pending: {}
})

const methods = {
  async load() {
    if (!preferences.connected) return
    try {
      const saved = await preferences.read()
      for (const group of TOOLS) {
        for (const row of group.rows) form.value[row.key] = saved[row.key]
      }
      state.value.loaded = true
    } catch (error) {
      state.value.error = errorText(error)
    }
  },
  async save(group: number, key: Tool, value: boolean) {
    if (!preferences.connected || state.value.pending[key]) return
    const previous = form.value[key]
    form.value[key] = value
    state.value.pending[key] = true
    try {
      const saved = await preferences.update({ [key]: value })
      form.value[key] = saved[key]
      state.value.errors[group] = undefined
    } catch (error) {
      form.value[key] = previous
      state.value.errors[group] = errorText(error)
    } finally {
      state.value.pending[key] = undefined
    }
  }
}

onMounted(methods.load)
</script>

<template>
  <UiSettingsSection
    v-for="(group, index) in TOOLS"
    :key="group.title"
    class="mt-6"
    :title="group.title"
    :description="group.description"
  >
    <UiNotice
      v-if="state.error || state.errors[index]"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ state.error || state.errors[index] }}
    </UiNotice>
    <UiSettingsRow
      v-for="row in group.rows"
      :key="row.key"
      :label="row.label"
      :description="row.desc"
    >
      <UiToggle
        :model-value="form[row.key]"
        :label="row.label"
        :disabled="!state.loaded || state.pending[row.key]"
        @update:model-value="methods.save(index, row.key, $event)"
      />
    </UiSettingsRow>
  </UiSettingsSection>
</template>
