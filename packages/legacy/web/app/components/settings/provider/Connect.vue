<script setup lang="ts">
import { requiresGlobalScope, type PresetFieldView, type PresetView, type ProviderDraft } from '~/lib/providers/types'

// Search can connect a custom SearXNG instance without a preset. Custom model protocols use their own editor.
const props = defineProps<{ preset?: PresetView, occupied?: ProviderDraft['scope'], canManageGlobal: boolean, busy: boolean }>()
const emit = defineEmits<{ submit: [draft: ProviderDraft], cancel: [] }>()

const search = computed<boolean>(() => !props.preset || props.preset.group === 'search')
const specs = computed<PresetFieldView[]>(() => props.preset?.fields ?? [
  { name: 'name', label: tt('Name'), required: false, placeholder: tt('Team SearXNG') },
  { name: 'base_url', label: tt('Instance URL'), required: true, placeholder: 'https://searx.example.com' }
])
const initialUrl = search.value ? '' : props.preset?.baseUrl ?? ''
const values = ref<Record<string, string>>(Object.fromEntries(specs.value.map(f => [f.name, f.name === 'base_url' ? initialUrl : ''])))
const privateNetwork = ref<boolean>(false)
const cloud = computed<boolean>(() => !search.value && !!props.preset?.cloud)
const optionValues = ref<Record<string, string>>(
  cloud.value ? Object.fromEntries((props.preset?.options ?? []).map(o => [o.name, o.defaultValue])) : {}
)
const mode = computed(() => optionValues.value.credential_mode ?? '')
const applies = (s: { modes?: string[] }) => !s.modes?.length || s.modes.includes(mode.value)
const fields = computed(() => search.value ? specs.value : specs.value.filter(applies))
const options = computed(() => cloud.value ? (props.preset?.options ?? []).filter(applies) : [])
// Local model servers are global. A local search preset still allows a personal connection.
const forcedGlobal = computed<boolean>(() => requiresGlobalScope(props.preset))
const shared = ref<boolean>(forcedGlobal.value)
const ready = computed<boolean>(() => (props.occupied !== 'personal' || (props.canManageGlobal && shared.value))
  && fields.value.every(f => !f.required || values.value[f.name]?.trim())
  && options.value.every(o => !o.required || optionValues.value[o.name]?.trim()))

// Sharing off takes the server's own identity away.
watch(shared, () => {
  const spec = props.preset?.options?.find(o => o.name === 'credential_mode')
  if (cloud.value && spec?.choices.find(c => c.value === mode.value)?.globalOnly && !shared.value) optionValues.value.credential_mode = spec.defaultValue
})

function submit() {
  const scope = forcedGlobal.value || (shared.value && (!search.value || props.canManageGlobal)) ? 'global' : 'personal'
  const draft: ProviderDraft = {
    scope,
    apiKey: values.value.api_key?.trim() || undefined,
    baseUrl: values.value.base_url?.trim() || undefined
  }
  if (props.preset) draft.presetId = props.preset.id
  else {
    draft.group = 'search'
    draft.type = 'searxng'
    draft.name = values.value.name?.trim() || undefined
  }
  if (search.value) draft.allowPrivateNetwork = !props.preset && scope === 'global' && privateNetwork.value
  if (cloud.value) draft.options = Object.fromEntries(options.value.map(o => [o.name, optionValues.value[o.name]?.trim() ?? '']))
  emit('submit', draft)
}
</script>

<template>
  <SettingsProviderForm
    v-model:shared="shared"
    :can-share="canManageGlobal && !forcedGlobal && occupied !== 'global' "
    :busy="busy"
    :ready="ready"
    :aria-label="preset ? tt('Connect {0}', [preset.name]) : tt('Add a custom search provider')"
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
      :key-url="preset?.keyUrl"
      :autofocus="index === 0"
    />
    <template #scope>
      <label
        v-if="canManageGlobal && shared && !preset"
        class="flex items-center gap-2 text-[11.5px] text-muted"
      >
        <UiToggle
          v-model="privateNetwork"
          :label="tt('Allow private network addresses')"
        />{{ tt('Private network') }}
      </label>
      <span
        v-if="occupied === 'personal'"
        class="text-xs font-medium text-strong"
      >{{ tt('You already have a personal connection. Enable sharing to add a separate server connection.') }}</span>
      <span
        v-else-if="search && (!shared || !canManageGlobal)"
        class="text-[11.5px] text-muted"
      >{{ !preset || preset.local ? tt('Only you will see and use it. It must be reachable from the internet.') : tt('Only you will see and use it.') }}</span>
      <span
        v-else-if="forcedGlobal"
        class="text-[11.5px] text-muted"
      >{{ preset?.group === 'classifier' ? tt('Server-wide: auto mode uses it for every user.') : tt('Shared with everyone: it runs on the server\'s network.') }}</span>
      <span
        v-else-if="!canManageGlobal || occupied === 'global'"
        class="text-[11.5px] text-muted"
      >{{ tt('Only you will see and use it.') }}</span>
    </template>
  </SettingsProviderForm>
</template>
