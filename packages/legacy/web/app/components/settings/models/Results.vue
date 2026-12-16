<script setup lang="ts">
import { contextLabel, type ModelCandidateView, type ProviderModelView } from '~/lib/providers/types'

defineProps<{
  discovering: boolean
  count?: number
  shown: (ModelCandidateView | ProviderModelView)[]
  enabledIds: Map<string, string>
  canFilter: boolean
  pending: (upstream: string) => boolean
}>()
const filter = defineModel<string>({ required: true })
const emit = defineEmits<{ toggle: [model: ModelCandidateView | ProviderModelView, enabled: boolean] }>()
</script>

<template>
  <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
    <SettingsLoader
      v-if="discovering"
      inline
    />
    <span v-else-if="count !== undefined">{{ tt('{0} available · {1} enabled', [count, enabledIds.size]) }}</span>
    <span class="flex-1" />
    <UiInput
      v-if="canFilter"
      v-model="filter"
      :aria-label="tt('Filter models')"
      icon="search"
      size="regular"
      :placeholder="tt('Filter models')"
      class="w-full bg-default max-w-[200px]"
    />
  </div>
  <p
    v-if="!discovering && !shown.length"
    class="text-xs text-muted"
  >
    {{ tt('No models found. Add one by ID below.') }}
  </p>
  <div
    v-else-if="shown.length"
    class="max-h-[260px] divide-y divide-line overflow-y-auto rounded-box border border-line"
  >
    <label
      v-for="model in shown"
      :key="'id' in model ? `saved:${model.id}` : `offered:${model.upstream}`"
      class="flex cursor-pointer items-center gap-3 px-3 py-2 text-xs hover:bg-hover"
    >
      <UiToggle
        :model-value="enabledIds.has(model.upstream)"
        :disabled="pending(model.upstream)"
        :label="tt('Use {0}', [model.upstream])"
        @update:model-value="emit('toggle', model, $event)"
      />
      <span class="truncate text-toned">{{ model.name || model.upstream }}</span>
      <span
        v-if="'id' in model || (model.name && model.name !== model.upstream)"
        class="truncate font-mono text-[11px] text-dimmed"
      >{{ model.upstream }}</span>
      <span
        v-if="'modelIds' in model && model.contextWindow"
        class="ml-auto text-dimmed"
      >{{ contextLabel(model.contextWindow) }}</span>
    </label>
  </div>
</template>
