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

const removing = ref<string>()
const selected = computed(() => props.provider.models.find(model => model.id === removing.value))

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
        @toggle="(model, enabled) => enabled ? setModel(model, true) : removing = 'id' in model ? model.id : undefined"
      />
      <SettingsProviderRemove
        v-if="selected && provider.editable"
        :key="selected.id"
        external
        open
        :target="selected.name || selected.upstream"
        :action="tt('Remove model')"
        :warning="provider.scope === 'global' ? tt('Everyone on this server will lose access to this model through this provider.') : tt('This model will disappear from your model picker.')"
        :remove="async () => !!(selected && await setModel(selected, false))"
        @update:open="removing = undefined"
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
