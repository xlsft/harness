<script setup lang="ts">
import { parseAmount } from '~/lib/providers/amount'
import { onScopeDispose, shallowRef } from 'vue'
import { errorText } from '~/lib/error'
import type { ModelCandidateView } from '~/lib/providers/types'
import type { AddImageModelInput, ImageProviderView, ImageModelView } from '~/lib/images/types'

const props = defineProps<{ provider: ImageProviderView, models: ImageModelView[], roles: string[], example: string, busy: boolean }>()
const emit = defineEmits<{ submit: [input: AddImageModelInput], toggle: [change: { upstream: string, name: string, enabled: boolean }] }>()
const draft = ref({ upstreamModel: '', name: '', perImage: '', roles: [] as string[] })

const providers = useProvidersStore()
const filter = ref('')
const manual = ref(false)
const discovering = ref(true)
const error = ref('')
const candidates = shallowRef<ModelCandidateView[]>([])
const enabledIds = computed(() => new Map(props.models.filter(model => model.enabled).map(model => [model.upstreamModel, model.id])))
const shown = computed(() => {
  const query = filter.value.trim().toLowerCase()
  return candidates.value.filter(model => !query || model.name.toLowerCase().includes(query) || model.upstream.toLowerCase().includes(query))
})
let disposed = false
onScopeDispose(() => {
  disposed = true
})
onMounted(async () => {
  try {
    const result = await providers.discover(props.provider.id)
    if (!disposed) candidates.value = result
  } catch (cause) {
    if (!disposed) error.value = errorText(cause)
  } finally {
    if (!disposed) discovering.value = false
  }
})

const price = computed(() => parseAmount(draft.value.perImage))

function submit() {
  const { upstreamModel, name, roles } = draft.value
  if (props.busy || !upstreamModel.trim()) return
  const amount = price.value
  if (amount === null) return
  emit('submit', {
    providerId: props.provider.id,
    upstreamModel: upstreamModel.trim(),
    name: name.trim() || undefined,
    roles: props.provider.personal ? undefined : roles,
    pricing: amount !== undefined ? { perImage: amount, input: 0, output: 0 } : undefined
  })
}

const addFields = computed(() => [
  { key: 'upstreamModel', label: tt('Model id at the provider'), placeholder: props.example },
  { key: 'name', label: tt('Name'), placeholder: tt('Shown in pickers (optional)') },
  { key: 'perImage', label: tt('Price per image, USD'), placeholder: tt('Approximate default when empty') }
] as const)
</script>

<template>
  <template v-if="!manual">
    <UiNotice
      v-if="error"
      variant="error"
    >
      {{ error }}
    </UiNotice>
    <SettingsModelsResults
      v-model="filter"
      :discovering="discovering"
      :shown="shown"
      :count="candidates.length"
      :enabled-ids="enabledIds"
      can-filter
      :pending="() => busy"
      @toggle="(model, enabled) => emit('toggle', { upstream: model.upstream, name: model.name, enabled })"
    />
    <UiButton
      size="md"
      class="self-start"
      :disabled="busy"
      @click="manual = true"
    >
      <UiIcon
        name="plus"
        :size="14"
      />{{ tt('Add by model ID') }}
    </UiButton>
  </template>
  <form
    v-else
    class="flex flex-col gap-3"
    :aria-label="tt('Add an image model')"
    @submit.prevent="submit"
  >
    <div class="set-tile grid gap-3 p-4 sm:grid-cols-2 sm:[&>label:first-child]:col-span-full">
      <UiField
        v-for="field in addFields"
        :key="field.key"
        v-model="draft[field.key]"
        :label="field.label"
        :placeholder="field.placeholder"
        :required="field.key === 'upstreamModel'"
        :inputmode="field.key === 'perImage' ? 'decimal' : undefined"
      />
    </div>
    <span
      v-if="price === null"
      role="alert"
      class="text-xs text-bad"
    >{{ tt('Enter zero or a positive amount using a decimal point or comma.') }}</span>
    <SettingsModelsImageRoles
      v-if="!provider.personal"
      v-model="draft.roles"
      :roles="roles"
      class="set-tile p-4"
      :label="tt('Everyone can use this model unless you select specific roles.')"
    />
    <div class="flex justify-end gap-2">
      <UiButton
        size="md"
        :disabled="busy"
        @click="manual = false"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        variant="primary"
        type="submit"
        :disabled="busy || price === null || !provider.id || !draft.upstreamModel.trim()"
      >
        {{ tt('Add model') }}
      </UiButton>
    </div>
  </form>
</template>
