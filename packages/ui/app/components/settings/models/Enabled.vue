<script setup lang="ts">
import { watch } from 'vue'
import type { ProviderMutations } from '~/composables/settings/useProviderCard'
import { useModelPricing } from '~/composables/settings/useModelPricing'
import { useEnabledModels } from '~/composables/settings/useProviderModels'
import type { ModelPriceView, PriceSourceName, ProviderModelView, ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  visible: boolean
  busy: ProviderMutations['busy']
  mutate: ProviderMutations['mutate']
}>()
const { enabledModels, defaultModel, toggleDefault, setEffort, toggleLevel, recommend } = useEnabledModels(props)
const canPrice = computed<boolean>(() => props.provider.editable && props.provider.billing !== 'plan')
const editingLevels = ref<string>('')
const { priceDraft, priceFields, priceValid, prices } = useModelPricing(props)
const priceLabel = (price?: ModelPriceView) => price ? `$${price.input} / $${price.output}` : 'price'
const PRICE_SOURCE: Record<PriceSourceName, string> = { hand: 'set by hand', list: 'from the provider\'s list', catalog: 'from the catalog', preset: 'from the preset' }
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
// Where a price came from and since when; empty for one from before sources were recorded.
function priceOrigin(m: ProviderModelView) {
  if (!m.pricingSource) return ''
  return m.pricingUpdatedAt ? `${PRICE_SOURCE[m.pricingSource]}, ${day(m.pricingUpdatedAt)}` : PRICE_SOURCE[m.pricingSource]
}

watch(() => props.provider.models.map(model => model.id), (ids) => {
  if (priceDraft.value && !ids.includes(priceDraft.value.id)) priceDraft.value = undefined
  if (editingLevels.value && !ids.includes(editingLevels.value)) editingLevels.value = ''
})
</script>

<template>
  <div
    v-if="visible"
    class="mr-3 mb-2.5 ml-[52px] flex flex-col overflow-hidden border border-default max-sm:ml-3"
  >
    <template
      v-for="{ model: m, levels, selected, savingLevels } in enabledModels"
      :key="m.id"
    >
      <div class="flex min-h-8 items-center gap-3 border-b border-default px-2.5 text-[12px] last:border-b-0">
        <span
          class="min-w-0 flex-1 truncate text-strong"
          :title="m.id"
        >{{ m.name }}</span>
        <!-- One model is the default for new sessions (this browser); none set means the server's. -->
        <SettingsCheckSwitch
          :checked="defaultModel === m.id"
          :label="tt('Use {0} by default', [m.name])"
          class="shrink-0 text-[11px]"
          @toggle="toggleDefault(m.id)"
        >
          {{ tt('default') }}
        </SettingsCheckSwitch>
        <SettingsModelsEfforts
          v-if="levels.length"
          :label="tt('Default effort for {0}', [m.name])"
          :levels="levels"
          :selected="selected"
          @select="setEffort(m.id, $event)"
        />
        <span
          v-else
          class="text-[11px] text-dimmed"
        >{{ tt('no effort levels') }}</span>
        <button
          v-if="canPrice"
          type="button"
          :aria-expanded="priceDraft?.id === m.id"
          :aria-label="tt('Price of {0}', [m.name])"
          :title="['Per 1M tokens, input / output', priceOrigin(m)].filter(Boolean).join('; ')"
          class="shrink-0 text-[11px] tabular-nums"
          :class="priceDraft?.id === m.id ? 'text-strong' : 'text-muted hover:text-strong'"
          @click="prices.toggle(m)"
        >
          {{ priceLabel(m.pricing) }}
        </button>
        <button
          v-if="provider.editable"
          type="button"
          :aria-expanded="editingLevels === m.id"
          :aria-label="tt('Effort levels {0} takes', [m.name])"
          class="shrink-0 text-[11px]"
          :class="editingLevels === m.id ? 'text-strong' : 'text-muted hover:text-strong'"
          @click="editingLevels = editingLevels === m.id ? '' : m.id"
        >
          {{ tt('levels') }}
        </button>
      </div>
      <form
        v-if="canPrice && priceDraft?.id === m.id"
        :aria-label="tt('Price of {0}', [m.name])"
        class="flex flex-wrap items-center gap-2 border-b border-default px-2.5 py-1.5 text-[11px] text-muted last:border-b-0"
        @submit.prevent="prices.commit(m.id, 'save')"
      >
        <span>{{ tt('USD per 1M tokens') }}</span>
        <label
          v-for="f in priceFields"
          :key="f.key"
          class="flex items-center gap-1 whitespace-nowrap"
        >
          {{ f.label }}
          <UiInput
            v-model="priceDraft[f.key]"
            inputmode="decimal"
            :placeholder="f.placeholder"
            class="w-full bg-default max-w-[76px]"
          />
        </label>
        <UiButton
          size="sm"
          type="submit"
          variant="primary"
          :disabled="!priceValid || prices.pending(m.id)"
        >
          {{ tt('Save') }}
        </UiButton>
        <span v-if="priceOrigin(m)">{{ priceOrigin(m) }}</span>
      </form>
      <div
        v-if="provider.editable && m.priceChangeHeld"
        role="group"
        :aria-label="tt('Price change held for {0}', [m.name])"
        class="flex flex-wrap items-center gap-2 border-b border-default px-2.5 py-1.5 text-[11px] text-muted last:border-b-0"
      >
        <span class="flex-1">
          {{ tt('Price change held, too large to apply by itself: {0} {1}, {2}. Still billed at {3}.', [PRICE_SOURCE[m.priceChangeHeld.source], priceLabel(m.priceChangeHeld.proposed), day(m.priceChangeHeld.heldAt), priceLabel(m.pricing)]) }}
        </span>
        <UiButton
          size="sm"
          :disabled="prices.pending(m.id)"
          @click="prices.commit(m.id, 'accept')"
        >
          {{ tt('Accept') }}
        </UiButton>
      </div>
      <template v-if="provider.editable && editingLevels === m.id">
        <SettingsModelsEfforts
          :label="tt('Effort levels {0} takes', [m.name])"
          :heading="tt('Takes')"
          :levels="ALL_EFFORTS"
          :selected="m.efforts"
          :disabled="savingLevels"
          @select="toggleLevel(m, $event)"
        />
        <SettingsModelsEfforts
          v-if="m.efforts.length"
          :label="tt('Effort recommended for {0}', [m.name])"
          :heading="tt('Recommended')"
          :levels="m.efforts"
          :selected="m.defaultEffort"
          :disabled="savingLevels"
          allow-none
          @select="recommend(m, $event)"
          @clear="recommend(m)"
        />
      </template>
    </template>
  </div>
</template>
