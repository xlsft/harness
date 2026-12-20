<script setup lang="ts">
// Settings > Models: how this user's requests run, on every device (synced preferences). A speed tier or cache lifetime
// applies where the model has it and is ignored elsewhere; the Advisor tool exists only with a model chosen here. The
// choices follow the models the catalog says have them; sessions opened from then on use them.
import { usePreferenceFields } from '~/composables/settings/usePreferenceFields'
import type { ProviderView } from '~/lib/providers/types'
import type { ModelTuningPreferences } from '~~/modules/rpc/runtime/types'

const props = defineProps<{ providers: ProviderView[], serverOnly?: boolean }>()
const store = useSessionStore()
const chat = props.serverOnly ? useWebChatStore() : undefined
const models = computed(() => chat ? chat.catalog?.models.map(m => m.capabilities) ?? [] : store.models)
const menu = ref<keyof ModelTuningPreferences>()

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
  { value: '1h', label: tt('1 hour'), hint: tt('Costs more to write; worth it with long pauses') },
  { value: '24h', label: tt('24 hours') }
]

// What the models here take, so a choice nothing has is not offered (unless it is already set).
const speedOptions = computed(() => SPEEDS.filter(o => !o.value || o.value === form.modelTuning.speedTier || models.value.some(m => m?.speedTiers?.includes(o.value))))
const ttlOptions = computed(() => TTLS.filter(o => !o.value || o.value === form.modelTuning.cacheTtl || models.value.some(m => m?.cacheTtls?.includes(o.value))))

const fields = computed(() => [
  { key: 'speedTier', label: tt('Speed'), description: tt('Balance response time and cost for new sessions.'), options: speedOptions.value },
  { key: 'cacheTtl', label: tt('Prompt cache lifetime'), description: tt('How long a provider can reuse the same prompt between requests.'), options: ttlOptions.value }
] as const)

function update(key: keyof ModelTuningPreferences, value: string) {
  menu.value = undefined
  return save('modelTuning', { ...form.modelTuning, [key]: value })
}
</script>

<template>
  <template v-if="loaded || error">
    <SettingsModelsSlots
      :providers="providers"
      :server-only="serverOnly"
    >
      <UiSettingsRow
        v-if="loaded && !serverOnly"
        variant="wide"
        :label="tt('Advisor')"
        :description="tt('Only for you. A second model can read your conversation and offer advice at an extra cost.')"
      >
        <div class="w-[300px] shrink-0 max-sm:w-full">
          <SettingsModelsPicker
            :providers="providers"
            :disabled="pending.has('modelTuning')"
            :model-value="form.modelTuning.advisorModel"
            :label="tt('Advisor model')"
            :fallback="tt('None')"
            @update:model-value="update('advisorModel', $event)"
          />
        </div>
      </UiSettingsRow>
    </SettingsModelsSlots>
    <template v-if="loaded">
      <h3 class="text-[13px] font-semibold text-strong">
        {{ tt('Request settings') }}
      </h3>
      <p class="set-desc mb-3">
        {{ tt('Tune speed and cost for new chats. Available options depend on the model.') }}
      </p>
      <UiSettingsRow
        v-for="field in fields"
        :key="field.key"
        variant="wide"
        :label="field.label"
        :description="field.description"
      >
        <UiMenu
          :label="field.label"
          size="xl"
          :open="menu === field.key"
          @update:open="menu = $event ? field.key : undefined"
        >
          <template #trigger>
            <button
              type="button"
              class="flex min-h-8 w-[300px] shrink-0 items-center justify-between gap-2 rounded-control border border-accented bg-default px-3 text-xs text-strong hover:border-line focus-visible:border-accent aria-expanded:border-accent max-sm:w-full"
              :aria-label="field.label"
              :disabled="pending.has('modelTuning')"
            >
              {{ field.options.find(option => option.value === form.modelTuning[field.key])?.label }}
              <UiIcon
                name="down"
                :size="14"
                class="text-muted"
              />
            </button>
          </template>
          <UiMenuItem
            v-for="option in field.options"
            :key="option.value"
            role="menuitemradio"
            reserve
            :checked="form.modelTuning[field.key] === option.value"
            :description="option.hint"
            @click="update(field.key, option.value)"
          >
            {{ option.label }}
          </UiMenuItem>
        </UiMenu>
      </UiSettingsRow>
    </template>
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
        <UiButton
          size="md"
          @click="retry"
        >
          {{ tt('Try again') }}
        </UiButton>
      </template>
    </UiNotice>
  </template>
</template>
