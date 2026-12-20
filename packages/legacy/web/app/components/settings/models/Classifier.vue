<script setup lang="ts">
// Classifiers page row: the chat model that decides tool calls when no classifier is in use or it is unsure.
import { slotModelOptions, type ClassifierChoiceName, type ProviderView } from '~/lib/providers/types'

const props = defineProps<{ providers: ProviderView[], canManageGlobal: boolean }>()
const state = useClassifierStore()
const open = ref(false)

const models = computed(() => slotModelOptions(props.providers).map(({ value, label, group }) => ({ value, label, group })))
const classifiers = computed(() => props.providers.filter(p => p.scope === 'global' && p.group === 'classifier' && p.enabled))

// An empty server-default model means the classifier / small slot (the Models page's background tasks).
const SLOT_LABEL = tt('Same as background tasks')
const modelLabel = (id: string) => (id ? models.value.find(m => m.value === id)?.label ?? id : SLOT_LABEL)
const classifierLabel = (id: string) => (id ? props.providers.find(p => p.id === id)?.name ?? id : tt('None'))

const my = computed(() => state.my)
const defaultModel = computed(() => my.value?.defaultLlmModel ?? '')

// The caller's classifier as one select value: '' follows the default, '-' is none, else a provider id.
const NONE = '-'
const myClassifier = computed(() => {
  const m = my.value?.mine
  if (!m || m.choice === 'default') return ''
  return m.choice === 'none' ? NONE : m.providerId
})
const classifierOptions = computed(() => [
  { value: '', label: tt('Server default'), hint: classifierLabel(my.value?.defaultProviderId ?? '') },
  { value: NONE, label: tt('None: rules, then the model') },
  ...classifiers.value.map(p => ({ value: p.id, label: p.name }))
])
function setMyClassifier(v: string) {
  const choice: ClassifierChoiceName = v === '' ? 'default' : v === NONE ? 'none' : 'provider'
  void state.setMine({ choice, providerId: choice === 'provider' ? v : '' })
}
</script>

<template>
  <div class="flex flex-col">
    <button
      type="button"
      aria-haspopup="dialog"
      class="set-tile flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover"
      :disabled="!my"
      @click="open = true"
    >
      <UiMonogram icon="ai" />
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="text-sm font-medium text-strong">{{ tt('Model as classifier') }}</span>
        <span class="set-desc truncate">{{ modelLabel(my?.mine.llmModel || defaultModel) }}</span>
      </span>
      <UiIcon
        name="right"
        :size="14"
        class="text-muted"
      />
    </button>
    <SettingsAddDialog
      v-if="my && open"
      :title="tt('Model as classifier')"
      @close="open = false"
    >
      <SettingsScope
        v-slot="{ server }"
        :editable="canManageGlobal && !!state.settings"
        :label="tt('Model as classifier')"
      >
        <div
          v-if="!server"
          class="set-list"
        >
          <div class="set-tile flex min-w-0 flex-col gap-2 p-4">
            <h3 class="text-[13px] font-semibold text-strong">
              {{ tt('My classifier') }}
            </h3>
            <p class="set-desc">
              {{ tt('Choose who reviews actions in Auto mode before the fallback model steps in.') }}
            </p>
            <UiSelect
              :model-value="myClassifier"
              :aria-label="tt('My classifier')"
              :options="classifierOptions"
              @update:model-value="setMyClassifier"
            />
          </div>
          <div class="set-tile flex min-w-0 flex-col gap-2 p-4">
            <h3 class="text-[13px] font-semibold text-strong">
              {{ tt('My fallback model') }}
            </h3>
            <p class="set-desc">
              {{ tt('Reviews actions when the classifier is off or unsure. Server default is {0}.', [modelLabel(defaultModel)]) }}
            </p>
            <SettingsModelsPicker
              :providers="providers"
              :model-value="my.mine.llmModel"
              :label="tt('My classifier model')"
              :fallback="tt('Server default')"
              @update:model-value="state.setMine({ llmModel: $event })"
            />
          </div>
        </div>
        <div
          v-else-if="state.settings"
          class="set-tile flex min-w-0 flex-col gap-2 p-4"
        >
          <h3 class="text-[13px] font-semibold text-strong">
            {{ tt('Server default') }}
          </h3>
          <p class="set-desc">
            {{ tt('Applies to everyone who has not chosen a fallback model.') }}
          </p>
          <SettingsModelsPicker
            :providers="providers"
            :model-value="state.settings.llmModel"
            :label="tt('Server default classifier model')"
            :fallback="SLOT_LABEL"
            @update:model-value="state.setDefaultModel"
          />
        </div>
      </SettingsScope>
    </SettingsAddDialog>
  </div>
</template>
