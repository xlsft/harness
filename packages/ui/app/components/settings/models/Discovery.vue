<script setup lang="ts">
import type { ProviderMutations } from '~/composables/settings/useProviderCard'
import { useProviderModels } from '~/composables/settings/useProviderModels'
import { contextLabel, type PresetView, type ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  autoOpen?: boolean
  hidden: boolean
  busy: ProviderMutations['busy']
  mutate: ProviderMutations['mutate']
}>()
const emit = defineEmits<{ changed: [], error: [message: string] }>()

const MODEL_FILTER_THRESHOLD = 10
const { open, toggle, refresh, discovering, candidates, filter, manual, shown, enabledIds, pending, setModel, addManual } = useProviderModels(props, emit)

defineExpose({ open, toggle, refresh })
</script>

<template>
  <div
    v-if="!hidden && open"
    class="flex flex-col pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
  >
    <div class="flex flex-col gap-1.5 border border-default p-2">
      <div class="flex items-center gap-2 text-[11.5px] text-muted">
        <span v-if="discovering">{{ tt('Asking the service for its models…') }}</span>
        <span v-else-if="candidates">{{ tt('{0} {1} · {2} on', [candidates.length, preset && !preset.discoversModels ? 'models in the preset' : 'models offered', provider.models.length]) }}</span>
        <span class="flex-1" />
        <UiInput
          v-if="(candidates?.length ?? 0) > MODEL_FILTER_THRESHOLD"
          v-model="filter"
          :aria-label="tt('Filter models')"
          :placeholder="tt('Filter')"
          class="w-full bg-default max-w-[200px]"
        />
      </div>
      <div class="max-h-[260px] overflow-y-auto">
        <label
          v-for="model in shown"
          :key="'id' in model ? `saved:${model.id}` : `offered:${model.upstream}`"
          class="flex cursor-pointer items-center gap-2 py-[3px] text-[11.5px] hover:bg-hover"
        >
          <UiToggle
            :model-value="enabledIds.has(model.upstream)"
            :disabled="pending(model.upstream)"
            :label="tt('Use {0}', [model.upstream])"
            @update:model-value="setModel(model, $event)"
          />
          <span class="truncate text-toned">{{ model.name || model.upstream }}</span>
          <span
            v-if="'id' in model || (model.name && model.name !== model.upstream)"
            class="truncate font-mono text-[11px] text-dimmed"
          >{{ model.upstream }}</span>
          <span
            v-if="'modelIds' in model"
            class="ml-auto text-dimmed"
          >{{ contextLabel(model.contextWindow) }}</span>
        </label>
      </div>
      <form
        class="flex gap-2"
        @submit.prevent="addManual"
      >
        <UiInput
          v-model="manual"
          :aria-label="tt('Model id for {0}', [provider.name])"
          :placeholder="tt('Another model by its id')"
          class="w-full bg-default"
        />
        <UiButton
          size="sm"
          type="submit"
          :disabled="!manual.trim() || pending(manual.trim())"
        >
          {{ tt('Add') }}
        </UiButton>
      </form>
    </div>
  </div>
</template>
