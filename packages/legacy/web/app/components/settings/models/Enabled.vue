<script setup lang="ts">
import { useModelRemoval } from '~/composables/settings/useProviderRemoval'
import { watch } from 'vue'
import type { ProviderMutations } from '~/composables/settings/useProviderCard'
import { useModelPricing } from '~/composables/settings/useModelPricing'
import { useEnabledModels } from '~/composables/settings/useEnabledModels'
import type { ModelPriceView, PriceSourceName, ProviderModelView, ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  visible: boolean
  busy: ProviderMutations['busy']
  mutate: ProviderMutations['mutate']
}>()
const { preferredModel, enabledModels, defaultModel, toggleDefault, setEffort, toggleLevel, recommend } = useEnabledModels(props)
const decision = computed(() => props.provider.group === 'classifier')
const canPrice = computed<boolean>(() => !decision.value && props.provider.editable && props.provider.billing !== 'plan')
const selectedId = ref<string>()
const current = computed(() => enabledModels.value.find(row => row.model.id === selectedId.value))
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
  if (selectedId.value && !ids.includes(selectedId.value)) selectedId.value = undefined
  if (priceDraft.value && !ids.includes(priceDraft.value.id)) priceDraft.value = undefined
  if (editingLevels.value && !ids.includes(editingLevels.value)) editingLevels.value = ''
})
const menu = ref<string>()
const removing = ref<string>()
const providers = useProvidersStore()
const remove = useModelRemoval(() => props.provider)
function removeModel(model: ProviderModelView) {
  if (decision.value) {
    const decisionModels = props.provider.models.filter(item => item.id !== model.id).map(item => item.upstream)
    return props.mutate('decision-models', () => providers.update(props.provider.id, { decisionModels }))
  }
  return props.mutate(`m:${model.upstream}`, () => remove(model.id))
}
function effortLabel(value: string) {
  const label = tt(value)
  return label.charAt(0).toLocaleUpperCase() + label.slice(1)
}
function editPrice(model: ProviderModelView) {
  menu.value = undefined
  selectedId.value = model.id
  if (priceDraft.value?.id !== model.id) prices.toggle(model)
}
defineExpose({ current })
</script>

<template>
  <div v-if="visible">
    <div
      v-if="!current"
      class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,245px),1fr))] gap-2.5 px-5 pb-5"
    >
      <div
        v-for="{ model: m, levels, selected } in enabledModels"
        :key="m.id"
        class="set-tile relative hover:bg-hover"
      >
        <button
          type="button"
          class="flex h-full min-h-20 w-full flex-col justify-between gap-3 rounded-box px-3.5 py-3 text-left"
          :aria-label="tt('Configure {0}', [m.name || m.upstream])"
          :disabled="decision && (!provider.editable || busy.has('decision-models'))"
          @click="decision ? toggleDefault(m.id) : selectedId = m.id"
        >
          <span class="flex w-full items-baseline gap-1.5 pr-6 text-[13px] font-medium text-strong">
            <span
              class="min-w-0 text-balance break-words"
              :title="m.name || m.upstream"
            >{{ m.name || m.upstream }}</span>
            <span
              v-if="defaultModel === m.id"
              class="shrink-0 text-xs font-medium text-accent"
            >{{ tt('Default') }}</span>
          </span>
          <span class="flex w-full flex-wrap items-end justify-between gap-x-2 gap-y-1 text-xs text-muted">
            <span
              v-if="decision"
              class="truncate"
              :title="m.upstream"
            >{{ m.upstream }}</span>
            <span v-if="levels.length">{{ tt('Default: {0}', [effortLabel(selected ?? levels[0]!)]) }}</span>
            <span
              v-if="m.priceChangeHeld && provider.editable"
              class="text-warn"
            >{{ tt('Review price') }}</span>
            <span
              v-if="provider.billing !== 'plan' && m.pricing"
              class="ml-auto whitespace-nowrap tabular-nums"
              :title="tt('Per million tokens · input ${0} · output ${1}', [m.pricing.input, m.pricing.output])"
            >
              {{ priceLabel(m.pricing) }}
            </span>
          </span>
        </button>
        <div
          v-if="!decision || provider.editable"
          class="absolute top-1.5 right-1.5"
        >
          <UiMenu
            :open="menu === m.id"
            :label="tt('Actions for {0}', [m.name])"
            @update:open="menu = $event ? m.id : undefined"
          >
            <template #trigger>
              <UiIconButton
                icon="more"
                class="[&_svg]:rotate-90"
                :label="tt('Actions for {0}', [m.name])"
                :size="30"
              />
            </template>
            <UiMenuItem
              :disabled="decision && (defaultModel === m.id || busy.has('decision-models'))"
              icon="check"
              :aria-label="tt('Use {0} by default', [m.name])"
              @click="menu = undefined; toggleDefault(m.id)"
            >
              {{ !decision && preferredModel === m.id ? tt('Use server default') : tt('Make default') }}
            </UiMenuItem>
            <UiMenuItem
              v-if="!decision"
              icon="sliders"
              @click="menu = undefined; selectedId = m.id"
            >
              {{ levels.length ? tt('Reasoning effort') : tt('Model settings') }}
            </UiMenuItem>
            <UiMenuItem
              v-if="canPrice"
              @click="editPrice(m)"
            >
              {{ tt('Edit pricing') }}
            </UiMenuItem>
            <UiMenuItem
              v-if="provider.editable"
              icon="trash"
              danger
              @click="menu = undefined; removing = m.id"
            >
              {{ tt('Remove model') }}
            </UiMenuItem>
          </UiMenu>
          <SettingsProviderRemove
            v-if="provider.editable && removing === m.id"
            external
            open
            :target="m.name || m.upstream"
            :action="tt('Remove model')"
            :warning="provider.scope === 'global' ? tt('Everyone on this server will lose access to this model through this provider.') : tt('This model will disappear from your model picker.')"
            :remove="() => removeModel(m)"
            @update:open="removing = undefined"
          />
        </div>
      </div>
    </div>
    <template
      v-for="{ model: m, savingLevels, levels, selected } in current ? [current] : []"
      :key="m.id"
    >
      <div class="flex flex-col gap-4 p-5">
        <div class="flex items-center gap-2">
          <UiIconButton
            icon="arrow-left"
            :label="tt('Back to models')"
            @click="selectedId = undefined"
          />
          <div class="min-w-0">
            <h3 class="truncate text-sm font-semibold text-strong">
              {{ m.name || m.upstream }}
            </h3>
            <p
              v-if="m.upstream !== m.name"
              class="set-desc truncate"
            >
              {{ m.upstream }}
            </p>
          </div>
        </div>
        <div class="flex items-center justify-between gap-4">
          <div>
            <div class="text-[13px] text-strong">
              {{ tt('Use by default') }}
            </div>
            <p class="set-desc">
              {{ tt('Use this model for new chats on this device. Turn it off to follow the server default.') }}
            </p>
          </div>
          <UiToggle
            :model-value="preferredModel === m.id"
            :label="tt('Use {0} by default', [m.name])"
            @update:model-value="toggleDefault(m.id)"
          />
        </div>
        <UiLevelSlider
          v-if="levels.length"
          class="set-tile w-full! p-4!"
          :label="tt('Reasoning effort')"
          :aria-label="tt('Default effort for {0}', [m.name])"
          :levels="levels.map(id => ({ id, label: tt(id) }))"
          :model-value="selected ?? levels[0]!"
          :recommended="m.defaultEffort"
          @update:model-value="value => { const level = levels.find(id => id === value); if (level) setEffort(m.id, level) }"
        />

        <p
          v-if="canPrice && m.pricing"
          class="set-desc"
        >
          {{ tt('Per million tokens · input ${0} · output ${1}', [m.pricing.input, m.pricing.output]) }}
        </p>
        <div
          v-if="provider.editable"
          class="flex flex-wrap items-center gap-2"
        >
          <div class="mr-auto text-[13px] text-strong">
            {{ tt('Provider settings') }}
          </div>
          <UiButton
            size="md"
            :aria-expanded="editingLevels === m.id"
            :aria-label="tt('Effort levels {0} takes', [m.name])"
            @click="editingLevels = editingLevels === m.id ? '' : m.id"
          >
            {{ tt('Effort levels') }}
          </UiButton>
          <UiButton
            v-if="canPrice"
            size="md"
            :aria-expanded="priceDraft?.id === m.id"
            :aria-label="tt('Price of {0}', [m.name])"
            @click="prices.toggle(m)"
          >
            {{ tt('Pricing') }}
          </UiButton>
        </div>
        <form
          v-if="canPrice && priceDraft?.id === m.id"
          :aria-label="tt('Price of {0}', [m.name])"
          class="flex flex-wrap items-center gap-3 text-xs text-muted"
          @submit.prevent="prices.commit(m.id, 'save')"
        >
          <span class="w-full">{{ tt('USD per 1M tokens') }}</span>
          <label
            v-for="f in priceFields"
            :key="f.key"
            class="flex flex-1 flex-col gap-1 whitespace-nowrap"
          >
            {{ f.label }}
            <UiInput
              v-model="priceDraft[f.key]"
              size="regular"
              inputmode="decimal"
              :placeholder="f.placeholder"
              class="w-full min-w-20 bg-default"
            />
          </label>
          <UiButton
            size="md"
            type="submit"
            variant="primary"
            :disabled="!priceValid || prices.pending(m.id)"
          >
            {{ tt('Save') }}
          </UiButton>
          <span
            v-if="!priceValid"
            role="alert"
            class="text-bad"
          >{{ tt('Enter input and output prices as zero or positive amounts. Use a decimal point or comma.') }}</span>
          <span v-if="priceOrigin(m)">{{ priceOrigin(m) }}</span>
        </form>
        <div
          v-if="provider.editable && m.priceChangeHeld"
          role="group"
          :aria-label="tt('Price change held for {0}', [m.name])"
          class="flex flex-wrap items-center gap-3 text-xs text-muted"
        >
          <span class="flex-1">
            {{ tt('Price change held, too large to apply by itself: {0} {1}, {2}. Still billed at {3}.', [PRICE_SOURCE[m.priceChangeHeld.source], priceLabel(m.priceChangeHeld.proposed), day(m.priceChangeHeld.heldAt), priceLabel(m.pricing)]) }}
          </span>
          <UiButton
            size="md"
            :disabled="prices.pending(m.id)"
            @click="prices.commit(m.id, 'accept')"
          >
            {{ tt('Accept') }}
          </UiButton>
        </div>
        <template v-if="provider.editable && editingLevels === m.id">
          <SettingsModelsEfforts
            :label="tt('Effort levels {0} takes', [m.name])"
            :heading="tt('Supported effort levels')"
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
      </div>
    </template>
  </div>
</template>
