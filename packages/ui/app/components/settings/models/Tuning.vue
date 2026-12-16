<script setup lang="ts">
// Settings > Models: how this user's requests run, on every device (synced preferences). A speed tier or cache lifetime
// applies where the model has it and is ignored elsewhere; the Advisor tool exists only with a model chosen here. The
// choices follow the models the catalog says have them; sessions opened from then on use them.
import { usePreferenceFields } from '~/composables/settings/usePreferenceFields'
import type { ProviderView } from '~/lib/providers/types'
import { slotModelOptions } from '~/lib/providers/types'
import type { ModelTuningPreferences } from '~~/modules/rpc/runtime/types'

const props = defineProps<{ providers: ProviderView[] }>()
const store = useSessionStore()

const { form, loaded, pending, save, retry, error } = usePreferenceFields({
  modelTuning: { speedTier: '', cacheTtl: '', advisorModel: '' }
})

const SPEEDS = [
  { value: '', label: tt('Provider default') },
  { value: 'fast', label: tt('Fast'), hint: tt('Faster output at a higher price') },
  { value: 'flex', label: tt('Flex'), hint: tt('Slower and cheaper') }
]
const TTLS = [
  { value: '', label: tt('Provider default') },
  { value: '1h', label: '1 hour', hint: tt('Costs more to write; worth it with long pauses') },
  { value: '24h', label: '24 hours' }
]
const advisors = computed(() => [{ value: '', label: tt('None') }, ...slotModelOptions(props.providers)])

// What the models here take, so a choice nothing has is not offered (unless it is already set).
const speedOptions = computed(() => SPEEDS.filter(o => !o.value || o.value === form.modelTuning.speedTier || store.models.some(m => m.speedTiers?.includes(o.value))))
const ttlOptions = computed(() => TTLS.filter(o => !o.value || o.value === form.modelTuning.cacheTtl || store.models.some(m => m.cacheTtls?.includes(o.value))))

const fields = computed(() => [
  { key: 'speedTier', label: tt('Speed'), name: tt('Speed tier'), options: speedOptions.value },
  { key: 'cacheTtl', label: tt('Prompt cache lifetime'), name: undefined, options: ttlOptions.value },
  { key: 'advisorModel', label: tt('Advisor'), name: tt('Advisor model'), options: advisors.value }
] as const)

function update(key: keyof ModelTuningPreferences, value: string) {
  return save('modelTuning', { ...form.modelTuning, [key]: value })
}
</script>

<template>
  <section
    v-if="loaded || error"
    class="flex flex-col gap-3"
    :aria-label="tt('How requests run')"
  >
    <h3 class="text-[12.5px] font-medium text-strong">
      {{ tt('How requests run') }}
    </h3>
    <div
      v-if="loaded"
      class="grid gap-3 sm:grid-cols-3"
    >
      <label
        v-for="field in fields"
        :key="field.key"
        class="flex flex-col gap-1 text-[11.5px] text-muted"
      >
        {{ field.label }}
        <UiSelect
          :disabled="pending.has('modelTuning')"
          :model-value="form.modelTuning[field.key]"
          :options="field.options"
          :aria-label="field.name ?? field.label"
          @update:model-value="update(field.key, String($event ?? ''))"
        />
      </label>
    </div>
    <p
      v-if="loaded"
      class="text-[11.5px] text-muted"
    >
      {{ tt('New sessions use these. Speed and cache apply only where the model has them. The advisor is a second model the agent can consult: it reads the conversation and costs what that model costs.') }}
    </p>
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
    >
      {{ error }}
      <template
        v-if="!loaded"
        #actions
      >
        <UiButton @click="retry">
          {{ tt('Try again') }}
        </UiButton>
      </template>
    </UiNotice>
  </section>
</template>
