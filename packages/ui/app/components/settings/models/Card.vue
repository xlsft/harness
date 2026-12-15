<script setup lang="ts">
import { useTemplateRef } from 'vue'
import type Balance from './Balance.vue'
import type Credentials from './Credentials.vue'
import { useModelPricing } from '~/composables/settings/useModelPricing'
import { useProviderModels } from '~/composables/settings/useProviderModels'
import type { ModelPriceView, PresetView, PriceSourceName, ProtocolView, ProviderModelView, ProviderView } from '~/lib/providers/types'
import { contextLabel } from '~/lib/providers/types'

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  protocols: ProtocolView[]
  canManageGlobal: boolean
  // Open the model list right away (just connected).
  autoOpen?: boolean
}>()
const emit = defineEmits<{ changed: [], error: [message: string] }>()

const connection = useConnectionStore()
const {
  card, classifier, enabledModels, defaultModel, toggleDefault, setEffort,
  open, openModels, discovering, candidates, filter, manual, shown, enabledIds, setModel, addManual,
  toggleLevel, saveLevels
} = useProviderModels(props, emit)
const { provider: p, actions, busy, mutate, editing, save, commit } = card
const needsKey = computed<boolean>(() => !!props.preset?.fields.some(field =>
  field.name === 'api_key' && field.required && (!field.modes?.length || field.modes.includes(p.value.options?.credential_mode ?? ''))
))
const editingLevels = ref<string>('')
const { priceDraft, priceFields, priceValid, prices } = useModelPricing(mutate)
const priceLabel = (price?: ModelPriceView) => price ? `$${price.input} / $${price.output}` : 'price'
const PRICE_SOURCE: Record<PriceSourceName, string> = { hand: 'set by hand', list: 'from the provider\'s list', catalog: 'from the catalog', preset: 'from the preset' }
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
// Where a price came from and since when; empty for one from before sources were recorded.
function priceOrigin(m: ProviderModelView) {
  if (!m.pricingSource) return ''
  return m.pricingUpdatedAt ? `${PRICE_SOURCE[m.pricingSource]}, ${day(m.pricingUpdatedAt)}` : PRICE_SOURCE[m.pricingSource]
}
// Decision models of a classifier provider (the preset's list; a custom one is set in the classifier).
const decisionModels = computed(() => props.preset?.defaultModels ?? [])

// --- Edit / key / disconnect -----------------------------------------------------------------------

const balance = useTemplateRef<InstanceType<typeof Balance>>('balance')
const credentials = useTemplateRef<InstanceType<typeof Credentials>>('credentials')

const meta = computed(() => {
  const parts: string[] = []
  if (!props.preset) parts.push(props.protocols.find(x => x.id === p.value.type)?.label ?? p.value.type)
  if (!props.preset || props.preset.local) parts.push(p.value.baseUrl)
  parts.push(p.value.keySet ? `key ${p.value.keyHint}` : 'no key')
  if (p.value.headerNames.length) parts.push(`${p.value.headerNames.length} header${p.value.headerNames.length > 1 ? 's' : ''}`)
  return parts.join(' · ')
})
</script>

<template>
  <div
    class="flex flex-col border-t border-default"
    :aria-label="`${p.name} (${p.scope === 'global' ? 'everyone' : 'yours'})`"
    role="group"
  >
    <SettingsModelsCustom
      v-if="editing"
      :group="p.group"
      :protocols="protocols.filter(x => x.group === p.group)"
      :can-manage-global="canManageGlobal"
      :busy="busy.has('save')"
      :provider="p"
      @update="save"
      @cancel="editing = false"
    />

    <template v-else>
      <SettingsProviderHeader
        :provider="p"
        :preset="preset"
        :meta="meta"
        :needs-key="needsKey"
        :actions="actions"
      >
        <UiButton
          v-if="!classifier"
          size="sm"
          :aria-expanded="open"
          @click="openModels"
        >
          {{ tt('Models{0}', [p.models.length ? ` · ${p.models.length}` : '']) }}
        </UiButton>
        <UiButton
          v-if="balance?.available"
          :disabled="balance.pending"
          size="sm"
          :aria-expanded="balance.editing"
          @click="balance?.toggle()"
        >
          {{ balance.label }}
        </UiButton>
        <UiButton
          v-if="!preset?.cloud"
          size="sm"
          :disabled="credentials?.pending"
          :aria-expanded="credentials?.mode === 'add'"
          @click="credentials?.edit({ kind: 'add' })"
        >
          {{ tt('Add key') }}
        </UiButton>
        <UiButton
          v-if="preset"
          size="sm"
          :disabled="credentials?.pending"
          :aria-expanded="credentials?.mode === 'primary'"
          @click="credentials?.edit({ kind: 'primary' })"
        >
          {{ p.keySet ? tt('Replace key') : tt('Set key') }}
        </UiButton>
        <UiButton
          v-else
          size="sm"
          @click="editing = true"
        >
          {{ tt('Edit') }}
        </UiButton>
      </SettingsProviderHeader>

      <SettingsModelsCredentials
        ref="credentials"
        :provider="p"
        :preset="preset"
        :commit="commit"
      />
    </template>

    <SettingsModelsBalance
      v-if="p.editable && p.group === 'llm'"
      :key="`${connection.version}:${p.id}`"
      ref="balance"
      :provider="p"
      :hidden="editing"
      @error="emit('error', $event)"
    />

    <template v-if="!editing">
      <SettingsProviderChoice
        v-if="classifier"
        :provider="p"
      />

      <!-- Classifier: its decision models -->
      <div
        v-if="classifier && decisionModels.length"
        class="flex flex-wrap items-center gap-1.5 pr-3 pb-2.5 pl-[52px] text-[11.5px] text-muted max-sm:pl-3"
      >
        {{ tt('Decision model{0}:', [decisionModels.length > 1 ? 's' : '']) }}
        <span
          v-for="m in decisionModels"
          :key="m.upstream"
          class="border border-default px-1.5 font-mono text-[11px] text-toned"
        >{{ m.upstream }}</span>
      </div>

      <!-- LLM: enabled models, and the offered ones when open -->
      <div
        v-if="!classifier && (p.models.length || open)"
        class="flex flex-col pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
      >
        <!-- Enabled models with their default effort for new sessions (levels the model offers). -->
        <div
          v-if="!open"
          class="flex flex-col overflow-hidden border border-default"
        >
          <template
            v-for="{ model: m, levels, selected } in enabledModels"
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
                v-if="p.editable && p.billing !== 'plan'"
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
                v-if="p.editable"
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
              v-if="priceDraft?.id === m.id"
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
                :disabled="!priceValid || busy.has(`price:${m.id}`)"
              >
                {{ tt('Save') }}
              </UiButton>
              <span v-if="priceOrigin(m)">{{ priceOrigin(m) }}</span>
            </form>
            <div
              v-if="p.editable && m.priceChangeHeld"
              role="group"
              :aria-label="tt('Price change held for {0}', [m.name])"
              class="flex flex-wrap items-center gap-2 border-b border-default px-2.5 py-1.5 text-[11px] text-muted last:border-b-0"
            >
              <span class="flex-1">
                {{ tt('Price change held, too large to apply by itself: {0} {1}, {2}. Still billed at {3}.', [PRICE_SOURCE[m.priceChangeHeld.source], priceLabel(m.priceChangeHeld.proposed), day(m.priceChangeHeld.heldAt), priceLabel(m.pricing)]) }}
              </span>
              <UiButton
                size="sm"
                :disabled="busy.has(`price:${m.id}`)"
                @click="prices.commit(m.id, 'accept')"
              >
                {{ tt('Accept') }}
              </UiButton>
            </div>
            <template v-if="editingLevels === m.id">
              <SettingsModelsEfforts
                :label="tt('Effort levels {0} takes', [m.name])"
                :heading="tt('Takes')"
                :levels="ALL_EFFORTS"
                :selected="m.efforts"
                :disabled="busy.has(`levels:${m.id}`)"
                @select="toggleLevel(m, $event)"
              />
              <SettingsModelsEfforts
                v-if="m.efforts.length"
                :label="tt('Effort recommended for {0}', [m.name])"
                :heading="tt('Recommended')"
                :levels="m.efforts"
                :selected="m.defaultEffort"
                :disabled="busy.has(`levels:${m.id}`)"
                allow-none
                @select="saveLevels(m.id, [...m.efforts], $event)"
                @clear="saveLevels(m.id, [...m.efforts], '')"
              />
            </template>
          </template>
        </div>

        <div
          v-else
          class="flex flex-col gap-1.5 border border-default p-2"
        >
          <div class="flex items-center gap-2 text-[11.5px] text-muted">
            <span v-if="discovering">{{ tt('Asking the service for its models…') }}</span>
            <span v-else-if="candidates">{{ tt('{0} {1} · {2} on', [candidates.length, preset && !preset.discoversModels ? 'models in the preset' : 'models offered', p.models.length]) }}</span>
            <span class="flex-1" />
            <UiInput
              v-if="(candidates?.length ?? 0) > 10"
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
                :disabled="busy.has(`m:${model.upstream}`)"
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
              :aria-label="tt('Model id for {0}', [p.name])"
              :placeholder="tt('Another model by its id')"
              class="w-full bg-default"
            />
            <UiButton
              size="sm"
              type="submit"
              :disabled="!manual.trim() || busy.has(`m:${manual.trim()}`)"
            >
              {{ tt('Add') }}
            </UiButton>
          </form>
        </div>
      </div>
    </template>
  </div>
</template>
