<script setup lang="ts">
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

// Settings > Models > Defaults: the server-wide default model per role (slots). Admins pick a global model
// or "Server default" for each row and the change is saved at once; everyone else sees the choices read-only.
// The plan slot has no row here and is kept as it is.
import type { ModelSlots, ProviderView } from '~/lib/providers/types'
import { emptySlots, slotModelOptions } from '~/lib/providers/types'

const providersStore = useProvidersStore()
const deviceStore = useDeviceStore()
const props = defineProps<{ providers: ProviderView[], serverOnly?: boolean }>()

const ROWS: { key: keyof ModelSlots, label: string, desc: string }[] = [
  { key: 'main', label: tt('Default model'), desc: tt('New sessions start with it.') },
  { key: 'subagent', label: tt('Subagents'), desc: tt('Fresh subagents use this model unless their type specifies one. Forks keep the parent model.') },
  { key: 'title', label: tt('Chat titles'), desc: tt('Uses the background model if left unset.') },
  { key: 'small', label: tt('Background tasks'), desc: tt('Summaries, web fetch and compaction.') }
]

const slots = ref<ModelSlots>(emptySlots())
const defaults = ref<ModelSlots>(emptySlots())
const editable = ref(false)
const loaded = ref(false)
const { pending: saving, run: submit } = useSubmissionLock()
const { error, run } = useSettingsAction()

const models = computed(() => slotModelOptions(props.providers))
// A slot's model by name; an id the catalog no longer has is shown as it is.
function name(id: string) {
  return id ? models.value.find(m => m.value === id)?.label ?? id : ''
}
function label(id: string, key: keyof ModelSlots) {
  if (id) return name(id)
  if (key === 'subagent') return tt('Session model')
  return defaults.value[key] ? tt('Server default ({0})', [name(defaults.value[key])]) : tt('Server default')
}

onMounted(() => run(async () => {
  const settings = await providersStore.getSlots()
  slots.value = settings.slots
  defaults.value = settings.defaults
  editable.value = settings.editable
  loaded.value = true
}))

function set(key: keyof ModelSlots, id: string) {
  if (!editable.value) return
  return submit(async () => {
    const previous = slots.value
    slots.value = { ...previous, [key]: id }
    const saved = await run(async () => {
      slots.value = await providersStore.setSlots(slots.value)
      if (!props.serverOnly && providersStore.connected) await deviceStore.refreshModels()
    })
    if (!saved) slots.value = previous
  })
}
</script>

<template>
  <section
    :aria-label="tt('Defaults')"
    class="mb-6 flex flex-col"
  >
    <div class="mb-3">
      <h3 class="text-sm font-semibold text-strong">
        {{ tt('Defaults') }}
      </h3>
      <p
        v-if="!serverOnly"
        class="set-desc mt-1"
      >
        {{ tt('Chat, subagent, title and background models apply to everyone. Choose your own advisor.') }}
      </p>
    </div>
    <SettingsScope
      v-slot="{ server }"
      :label="tt('Defaults')"
      :editable="editable && !!$slots.default && !serverOnly"
    >
      <UiNotice
        v-if="error"
        variant="error"
        appearance="outline"
        class="mb-3"
      >
        {{ error }}
      </UiNotice>
      <template v-if="loaded && (server || !editable || !$slots.default || serverOnly)">
        <UiSettingsRow
          v-for="row in ROWS"
          :key="row.key"
          variant="wide"
          :label="row.label"
          :description="row.desc"
        >
          <div
            v-if="editable"
            class="w-[300px] shrink-0 max-sm:w-full"
          >
            <SettingsModelsPicker
              :providers="providers"
              :model-value="slots[row.key]"
              :fallback="label('', row.key)"
              :label="row.label"
              :disabled="saving"
              @update:model-value="set(row.key, $event)"
            />
          </div>
          <span
            v-else
            class="text-[12.5px]"
            :class="slots[row.key] ? 'text-strong' : 'text-muted'"
          >{{ label(slots[row.key], row.key) }}</span>
        </UiSettingsRow>
      </template>
      <slot v-if="!server" />
    </SettingsScope>
  </section>
</template>
