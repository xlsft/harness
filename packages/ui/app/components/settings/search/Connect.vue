<script setup lang="ts">
// Connect form of Settings > Search: a preset's fields only (usually the API key, an instance URL for
// SearXNG), or for a custom provider a name and a SearXNG-compatible URL. Admins may share the connection
// with everyone; a shared SearXNG may then reach the server's private network.
import type { PresetView, ProviderDraft } from '~/lib/providers/types'

const props = defineProps<{ preset?: PresetView, canManageGlobal: boolean, busy: boolean }>()
const emit = defineEmits<{ submit: [draft: ProviderDraft], cancel: [] }>()

const custom = computed(() => !props.preset)
const fields = computed(() => props.preset?.fields ?? [
  { name: 'name', label: tt('Name'), required: false, placeholder: tt('Team SearXNG') },
  { name: 'base_url', label: tt('Instance URL'), required: true, placeholder: 'https://searx.example.com' }
])
const values = ref<Record<string, string>>(Object.fromEntries(fields.value.map(f => [f.name, ''])))
const shared = ref(false)
const privateNetwork = ref(false)
const ready = computed(() => fields.value.every(f => !f.required || values.value[f.name]?.trim()))
const reachesNetwork = computed(() => custom.value || !!props.preset?.local)

function submit() {
  const scope = shared.value && props.canManageGlobal ? 'global' : 'personal'
  emit('submit', {
    scope,
    ...(props.preset ? { presetId: props.preset.id } : { group: 'search', type: 'searxng', name: values.value.name?.trim() || undefined }),
    apiKey: values.value.api_key?.trim() || undefined,
    baseUrl: values.value.base_url?.trim() || undefined,
    allowPrivateNetwork: custom.value && scope === 'global' && privateNetwork.value
  })
}
</script>

<template>
  <SettingsProviderForm
    v-model:shared="shared"
    :can-share="canManageGlobal"
    :busy="busy"
    :ready="ready"
    :aria-label="preset ? tt('Connect {0}', [preset.name]) : tt('Add a custom search provider')"
    @submit="submit"
    @cancel="emit('cancel')"
  >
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
        v-if="canManageGlobal && shared && custom"
        class="flex items-center gap-2 text-[11.5px] text-muted"
      >
        <UiToggle
          v-model="privateNetwork"
          :label="tt('Allow private network addresses')"
        />{{ tt('Private network') }}
      </label>
      <span
        v-if="!shared || !canManageGlobal"
        class="text-[11.5px] text-muted"
      >{{ tt('Only you will see and use it{0}.', [reachesNetwork ? '; it must be reachable from the internet' : '']) }}</span>
    </template>
  </SettingsProviderForm>
</template>
