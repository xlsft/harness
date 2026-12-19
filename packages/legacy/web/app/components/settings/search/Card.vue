<script setup lang="ts">
import { useProviderCard } from '~/composables/settings/useProviderCard'

// One connected search provider (Settings > Search): status (key, last test), Test / options / key or URL /
// enable / disconnect for whoever may change it, and which provider is in use (the default for everyone,
// the caller's own choice). Global providers are read-only for non-admins, but anyone may use them.
import type { PresetOptionView, PresetView, ProviderPatch, ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  // The options it may set (its preset's; a custom SearXNG takes the SearXNG preset's).
  specs: PresetOptionView[]
  // Open the options right away (just connected).
  autoOpen?: boolean
}>()
const emit = defineEmits<{ changed: [], error: [message: string] }>()

const { provider: p, providersStore, actions, busy, mutate, editing, save } = useProviderCard(props, emit)
const showOptions = ref(!!props.autoOpen && props.specs.length > 0)

// Key (presets with one) or URL and name (SearXNG instances).
const hasKey = computed(() => !!props.preset?.fields.some(f => f.name === 'api_key'))
const hasUrl = computed(() => !props.preset || props.preset.fields.some(f => f.name === 'base_url'))
const newKey = ref('')
const newUrl = ref('')
const newName = ref('')
function startEdit() {
  editing.value = !editing.value
  newKey.value = ''
  newUrl.value = p.value.baseUrl
  newName.value = props.preset ? '' : p.value.name
}

function saveEdit() {
  const patch: ProviderPatch = {}
  if (hasKey.value && newKey.value.trim()) patch.apiKey = newKey.value.trim()
  if (hasUrl.value && newUrl.value.trim() && newUrl.value.trim() !== p.value.baseUrl) patch.baseUrl = newUrl.value.trim()
  if (!props.preset && newName.value.trim() !== p.value.name) patch.name = newName.value.trim()
  if (Object.keys(patch).length) void save(patch)
  else editing.value = false
}

// A refused change redraws the fields from the stored options.
const optionsKey = ref(0)
async function saveOptions(options: Record<string, string>) {
  if (!await mutate('options', () => providersStore.update(p.value.id, { options }))) optionsKey.value++
}

const meta = computed(() => {
  const parts: string[] = []
  if (hasUrl.value) parts.push(p.value.baseUrl)
  if (hasKey.value) parts.push(p.value.keySet ? `key ${p.value.keyHint}` : 'no key')
  const set = props.specs.filter(o => p.value.options?.[o.name]).map(o => `${o.label.toLowerCase()} ${o.choices.find(c => c.value === p.value.options![o.name])?.label.toLowerCase() ?? p.value.options![o.name]}`)
  return [...parts, ...set].join(' · ')
})
</script>

<template>
  <div
    class="flex flex-col"
    :aria-label="`${p.name} (${p.scope === 'global' ? 'everyone' : 'yours'})`"
    role="group"
  >
    <SettingsProviderHeader
      :provider="p"
      :preset="preset"
      :meta="meta"
      :needs-key="hasKey"
      :actions="actions"
    >
      <UiButton
        v-if="specs.length"
        size="md"
        :aria-expanded="showOptions"
        @click="showOptions = !showOptions"
      >
        {{ tt('Options') }}
      </UiButton>
      <UiButton
        size="md"
        :aria-expanded="editing"
        :disabled="actions.testing"
        @click="startEdit"
      >
        {{ hasKey && !hasUrl ? (p.keySet ? tt('Replace key') : tt('Set key')) : tt('Edit') }}
      </UiButton>
    </SettingsProviderHeader>

    <form
      v-if="editing"
      class="flex flex-wrap gap-2 pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
      @submit.prevent="saveEdit"
    >
      <UiInput
        v-if="!preset"
        v-model="newName"
        size="regular"
        type="text"
        :aria-label="tt('Name of {0}', [p.name])"
        :placeholder="tt('Name')"
        class="w-full bg-default max-w-[180px]"
      />
      <UiInput
        v-if="hasUrl"
        v-model="newUrl"
        size="regular"
        type="url"
        :aria-label="tt('Instance URL of {0}', [p.name])"
        placeholder="https://searx.example.com"
        class="w-full bg-default min-w-[220px] flex-1"
      />
      <UiInput
        v-if="hasKey"
        v-model="newKey"
        size="regular"
        type="password"
        autocomplete="off"
        :aria-label="tt('New API key for {0}', [p.name])"
        :placeholder="tt('New API key')"
        class="w-full bg-default min-w-[220px] flex-1"
      />
      <UiButton
        size="md"
        type="submit"
        variant="primary"
        :disabled="busy.has('save')"
      >
        {{ tt('Save') }}
      </UiButton>
    </form>

    <SettingsProviderChoice :provider="p" />

    <SettingsSearchOptions
      v-if="showOptions && p.editable && specs.length"
      :key="optionsKey"
      :specs="specs"
      :values="p.options ?? {}"
      :name="p.name"
      :disabled="busy.has('options')"
      @save="saveOptions"
    />
  </div>
</template>
