<script setup lang="ts">
// Form of a custom provider (Settings > Providers): every field is the user's, protocol, name, base URL,
// key, extra headers. New and edited providers share it; keys and header values are write-only, so an edit
// sends them only when typed. Admins may share an LLM provider with everyone and let it reach private
// networks; classifier providers are always server-wide.
import type { ProtocolView, ProviderDraft, ProviderGroupName, ProviderPatch, ProviderView } from '~/lib/providers/types'
import { parseHeaders } from '~/lib/providers/types'

interface CustomForm {
  type: string
  name: string
  baseUrl: string
  apiKey: string
  clearKey: boolean
  headers: string
  shared: boolean
  allowPrivateNetwork: boolean
}

const props = defineProps<{
  group: ProviderGroupName
  protocols: ProtocolView[]
  canManageGlobal: boolean
  busy: boolean
  // The provider being edited; none for a new one.
  provider?: ProviderView
}>()
const emit = defineEmits<{ create: [draft: ProviderDraft], update: [patch: ProviderPatch], cancel: [] }>()

const p = props.provider
const form = ref<CustomForm>({
  type: p?.type ?? props.protocols[0]?.id ?? '',
  name: p?.name === p?.id ? '' : p?.name ?? '',
  baseUrl: p?.baseUrl ?? '',
  apiKey: '',
  clearKey: false,
  headers: '',
  shared: props.group === 'classifier' || p?.scope === 'global',
  allowPrivateNetwork: p?.allowPrivateNetwork ?? false
})
const headerError = ref<string>()
const protocol = computed(() => props.protocols.find(x => x.id === form.value.type))
const global = computed(() => props.group === 'classifier' || form.value.shared)

function submit() {
  const { type, name, baseUrl, apiKey, clearKey, headers: rawHeaders, allowPrivateNetwork } = form.value
  const headers = rawHeaders.trim() ? parseHeaders(rawHeaders) : undefined
  if (typeof headers === 'string') {
    headerError.value = headers
    return
  }
  headerError.value = undefined
  if (p) {
    emit('update', {
      type,
      name,
      baseUrl,
      apiKey: clearKey ? '' : apiKey || undefined,
      headers,
      allowPrivateNetwork: p.scope === 'global' ? allowPrivateNetwork : undefined
    })
    return
  }
  emit('create', {
    scope: global.value ? 'global' : 'personal',
    group: props.group,
    type,
    name,
    baseUrl,
    apiKey: apiKey || undefined,
    headers,
    allowPrivateNetwork: global.value && allowPrivateNetwork
  })
}
</script>

<template>
  <SettingsProviderForm
    v-model:shared="form.shared"
    :can-share="!provider && canManageGlobal && group === 'llm'"
    :busy="busy"
    :ready="!!form.baseUrl && !!form.type"
    :action="provider ? tt('Save') : tt('Add')"
    :aria-label="provider ? tt('Edit {0}', [provider.name]) : tt('New custom provider')"
    @submit="submit"
    @cancel="emit('cancel')"
  >
    <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
      <label class="flex flex-col gap-1 text-[11.5px] text-muted">
        {{ tt('Protocol') }}
        <UiSelect
          v-model="form.type"
          :aria-label="tt('Protocol')"
          :options="protocols.map(t => ({ value: t.id, label: t.label }))"
        />
      </label>
      <label class="flex flex-col gap-1 text-[11.5px] text-muted">
        {{ tt('Name') }}
        <UiInput
          v-model="form.name"
          required
          placeholder="e.g. Team gateway"
          size="regular"
          class="w-full bg-default"
        />
      </label>
      <label class="col-span-2 flex flex-col gap-1 text-[11.5px] text-muted max-sm:col-span-1">
        {{ group === 'classifier' ? tt('Endpoint URL') : tt('Base URL') }}
        <UiInput
          v-model="form.baseUrl"
          type="url"
          required
          :placeholder="protocol?.baseUrlHint ?? 'https://api.example.com/v1'"
          size="regular"
          class="w-full bg-default"
        />
      </label>
      <label class="col-span-2 flex flex-col gap-1 text-[11.5px] text-muted max-sm:col-span-1">
        {{ group === 'classifier' ? tt('API key or bearer token') : tt('API key') }}
        <UiInput
          v-model="form.apiKey"
          type="password"
          autocomplete="off"
          :disabled="form.clearKey"
          :placeholder="provider?.keySet ? tt('Set ({0}); leave empty to keep it', [provider.keyHint]) : tt('Optional; stored encrypted, never shown again')"
          size="regular"
          class="w-full bg-default"
        />
      </label>
      <label class="col-span-2 flex flex-col gap-1 text-[11.5px] text-muted max-sm:col-span-1">
        {{ tt('Extra headers') }}
        <textarea
          v-model="form.headers"
          rows="2"
          :placeholder="provider?.headerNames.length ? tt('Set: {0}. Type new ones to replace them', [provider.headerNames.join(', ')]) : tt('One per line, e.g. X-Team: core')"
          class="w-full resize-y border border-accented bg-default px-2 py-1.5 font-mono text-[12px] text-strong outline-none focus:border-accent"
        />
        <span
          v-if="headerError"
          role="alert"
          class="text-bad"
        >{{ headerError }}</span>
      </label>
    </div>
    <template #scope>
      <label
        v-if="provider?.keySet"
        class="flex items-center gap-2 text-[11.5px] text-muted"
      >
        <UiToggle
          v-model="form.clearKey"
          :label="tt('Remove the key')"
        />{{ tt('Remove the key') }}
      </label>
      <label
        v-if="canManageGlobal && (provider ? provider.scope === 'global' : global)"
        class="flex items-center gap-2 text-[11.5px] text-muted"
      >
        <UiToggle
          v-model="form.allowPrivateNetwork"
          :label="tt('Allow private network')"
        />{{ tt('Allow private network') }}
      </label>
    </template>
  </SettingsProviderForm>
</template>
