<script setup lang="ts">
import type { PresetFieldView } from '~/lib/providers/types'

const props = defineProps<{ field: PresetFieldView, keyUrl?: string, autofocus: boolean }>()
const model = defineModel<string>()
const type = computed<'password' | 'url' | 'text'>(() => {
  if (props.field.name === 'api_key') return 'password'
  return props.field.name === 'name' ? 'text' : 'url'
})
</script>

<template>
  <label
    class="flex flex-col gap-1 text-[11.5px] text-muted"
  >
    <span class="flex items-center gap-2">
      {{ field.label }}
      <span class="flex-1" />
      <AppExternalLink
        v-if="field.name === 'api_key' && keyUrl"
        :href="keyUrl"
      >{{ tt('Get a key') }}</AppExternalLink>
    </span>
    <textarea
      v-if="field.multiline"
      v-model="model"
      rows="5"
      autocomplete="off"
      spellcheck="false"
      :required="field.required"
      :placeholder="field.placeholder"
      class="w-full border border-accented bg-default px-2 py-1 font-mono text-[11.5px] text-strong outline-none [-webkit-text-security:disc] focus:border-accent"
    />
    <UiInput
      v-else
      v-model="model"
      :type="type"
      :autocomplete="field.name === 'api_key' ? 'off' : undefined"
      :autofocus="autofocus"
      :required="field.required"
      :placeholder="field.placeholder || (field.name === 'api_key' ? tt('Stored encrypted, never shown again') : '')"
      size="regular"
      class="w-full bg-default"
    />
  </label>
</template>
