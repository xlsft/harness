<script setup lang="ts">
import type { ProviderMutations } from '~/composables/settings/useProviderCard'
import { useProviderModels } from '~/composables/settings/useProviderModels'
import type { PresetView, ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  autoOpen?: boolean
  hidden: boolean
  busy: ProviderMutations['busy']
  mutate: ProviderMutations['mutate']
}>()
const emit = defineEmits<{ changed: [], error: [message: string] }>()

const { open, toggle, refresh, discovering, candidates, canFilter, filter, manual, shown, enabledIds, pending, setModel, addManual } = useProviderModels(props, emit)

defineExpose({ open, toggle, refresh })
</script>

<template>
  <div
    v-if="!hidden && open"
    class="flex flex-col px-5 py-4"
  >
    <div class="flex flex-col gap-3">
      <SettingsModelsResults
        v-model="filter"
        :discovering="discovering"
        :count="candidates?.length"
        :shown="shown"
        :enabled-ids="enabledIds"
        :can-filter="canFilter"
        :pending="pending"
        @toggle="setModel"
      />
      <form
        class="flex flex-col gap-2"
        @submit.prevent="addManual"
      >
        <span class="text-xs text-toned">{{ tt('Add by model ID') }}</span>
        <div class="flex items-center gap-2">
          <UiInput
            v-model="manual"
            size="regular"
            spellcheck="false"
            autocapitalize="off"
            :aria-label="tt('Model id for {0}', [provider.name])"
            :placeholder="tt('Paste the exact ID from your provider')"
            class="w-full bg-default"
          />
          <UiButton
            size="md"
            type="submit"
            :disabled="!manual.trim() || enabledIds.has(manual.trim()) || pending(manual.trim())"
          >
            {{ tt('Add') }}
          </UiButton>
        </div>
        <p
          v-if="enabledIds.has(manual.trim())"
          role="status"
          class="text-xs text-muted"
        >
          {{ tt('This model is already enabled.') }}
        </p>
      </form>
    </div>
  </div>
</template>
