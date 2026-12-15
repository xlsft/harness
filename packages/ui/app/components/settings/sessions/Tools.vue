<script setup lang="ts">
import { usePreferenceFields } from '~/composables/settings/usePreferenceFields'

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

const { form, loaded, pending, errors, failure, save } = usePreferenceFields({
  lspEnabled: true,
  lspDiagnostics: true,
  lspDiagnosticsStartServer: false,
  ideDiffs: true,
  ideReviewAllEdits: false
})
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
      v-if="failure || errors[index]"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ failure || errors[index] }}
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
        :disabled="!loaded || pending.has(row.key)"
        @update:model-value="save(row.key, $event, index)"
      />
    </UiSettingsRow>
  </UiSettingsSection>
</template>
