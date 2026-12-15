<script setup lang="ts">
// Connect form of a preset (Settings > Providers): only the fields the service needs (usually the API key,
// a URL for a local server), a link to where its keys are made, and, for admins only, whether to share the
// connection with everyone. Classifier providers are always server-wide. A cloud platform also asks how to sign in:
// its credential mode decides which fields and options apply, and the server's own identity is for shared connections.
import type { PresetView, ProviderDraft } from '~/lib/providers/types'

const props = defineProps<{ preset: PresetView, canManageGlobal: boolean, busy: boolean }>()
const emit = defineEmits<{ submit: [draft: ProviderDraft], cancel: [] }>()

const values = ref<Record<string, string>>(
  Object.fromEntries(props.preset.fields.map(f => [f.name, f.name === 'base_url' ? props.preset.baseUrl : '']))
)
const cloud = computed(() => !!props.preset.cloud)
const optionValues = ref<Record<string, string>>(
  cloud.value ? Object.fromEntries((props.preset.options ?? []).map(o => [o.name, o.defaultValue])) : {}
)
const mode = computed(() => optionValues.value.credential_mode ?? '')
const applies = (s: { modes?: string[] }) => !s.modes?.length || s.modes.includes(mode.value)
const fields = computed(() => props.preset.fields.filter(applies))
const options = computed(() => cloud.value ? (props.preset.options ?? []).filter(applies) : [])
// Classifiers and local servers can only be connected for everyone.
const forcedGlobal = computed(() => props.preset.group === 'classifier' || props.preset.local)
const shared = ref(forcedGlobal.value)
const ready = computed(() => fields.value.every(f => !f.required || values.value[f.name]?.trim())
  && options.value.every(o => !o.required || optionValues.value[o.name]?.trim()))

// Sharing off takes the server's own identity away.
watch(shared, () => {
  const spec = props.preset.options?.find(o => o.name === 'credential_mode')
  if (cloud.value && spec?.choices.find(c => c.value === mode.value)?.globalOnly && !shared.value) optionValues.value.credential_mode = spec.defaultValue
})

function submit() {
  emit('submit', {
    scope: shared.value || forcedGlobal.value ? 'global' : 'personal',
    presetId: props.preset.id,
    apiKey: values.value.api_key?.trim() || undefined,
    baseUrl: values.value.base_url?.trim() || undefined,
    options: cloud.value ? Object.fromEntries(options.value.map(o => [o.name, optionValues.value[o.name]?.trim() ?? ''])) : undefined
  })
}
</script>

<template>
  <SettingsProviderForm
    v-model:shared="shared"
    :can-share="canManageGlobal && !forcedGlobal"
    :busy="busy"
    :ready="ready"
    :aria-label="tt('Connect {0}', [preset.name])"
    @submit="submit"
    @cancel="emit('cancel')"
  >
    <label
      v-for="o in options"
      :key="o.name"
      class="flex flex-col gap-1 text-[11.5px] text-muted"
    >
      {{ o.label }}
      <UiSelect
        v-if="o.kind === 'select'"
        v-model="optionValues[o.name]"
        :aria-label="o.label"
        :options="o.choices.filter(choice => shared || !choice.globalOnly)"
      />
      <UiInput
        v-else
        v-model="optionValues[o.name]"
        type="text"
        autocomplete="off"
        spellcheck="false"
        :required="o.required"
        :placeholder="o.placeholder"
        size="regular"
        class="w-full bg-default"
      />
    </label>
    <SettingsProviderField
      v-for="(field, index) in fields"
      :key="field.name + field.label"
      v-model="values[field.name]"
      :field="field"
      :key-url="preset.keyUrl"
      :autofocus="index === 0"
    />
    <template #scope>
      <span
        v-if="forcedGlobal"
        class="text-[11.5px] text-muted"
      >{{ preset.group === 'classifier' ? tt('Server-wide: auto mode uses it for every user.') : tt('Shared with everyone: it runs on the server\'s network.') }}</span>
      <span
        v-else-if="!canManageGlobal"
        class="text-[11.5px] text-muted"
      >{{ tt('Only you will see and use it.') }}</span>
    </template>
  </SettingsProviderForm>
</template>
