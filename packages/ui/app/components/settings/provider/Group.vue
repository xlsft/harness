<script setup lang="ts">
import { errorText } from '~/lib/error'
import type { PresetView, ProviderDraft, ProviderGroupName, ProviderView } from '~/lib/providers/types'

const props = defineProps<{
  group: ProviderGroupName
  presets: PresetView[]
  providers: ProviderView[]
  canManageGlobal: boolean
  customDescription: string
  refresh: () => void | Promise<void>
}>()
const emit = defineEmits<{ error: [message: string] }>()
defineSlots<{
  before?(): unknown
  rows?(): unknown
  custom?(props: { busy: boolean, create: (draft: ProviderDraft) => Promise<void>, cancel: () => void }): unknown
  card(props: { provider: ProviderView, preset?: PresetView, fresh: boolean }): unknown
}>()

const store = useProvidersStore()
const state = ref<{ connecting?: string, addingCustom?: boolean, busy?: boolean, fresh?: string }>({})

async function create(draft: ProviderDraft) {
  if (state.value.busy) return
  state.value.busy = true
  try {
    const provider = await store.create(draft)
    state.value = { fresh: provider.id, busy: true }
    await props.refresh()
  } catch (cause) {
    emit('error', errorText(cause))
  } finally {
    state.value.busy = undefined
  }
}

const canAdd = computed<boolean>(() => props.group !== 'classifier' || props.canManageGlobal)
const groups = computed(() => {
  const byPreset = new Map(props.presets.map(preset => [preset.id, [] as ProviderView[]]))
  const custom: ProviderView[] = []
  for (const provider of props.providers) {
    const connections = provider.presetId && byPreset.get(provider.presetId)
    if (connections) connections.push(provider)
    else custom.push(provider)
  }

  const presets = props.presets.map((preset) => {
    const providers = byPreset.get(preset.id)!
    // Local search endpoints can have personal connections. Local model servers and classifiers cannot.
    const globalOnly = props.group === 'classifier' || (props.group === 'llm' && preset.local)
    const adminOnly = globalOnly && !props.canManageGlobal
    const scopes = props.canManageGlobal && !globalOnly ? 2 : 1
    const canConnect = !adminOnly && providers.filter(provider => provider.editable).length < scopes
    return { preset, providers, adminOnly, canConnect }
  })
  return { presets, custom }
})
</script>

<template>
  <section class="mb-8 overflow-hidden border border-default">
    <slot name="before" />
    <div
      v-for="{ preset, providers: connections, adminOnly, canConnect } in groups.presets"
      :key="preset.id"
      class="flex flex-col border-t border-default first:border-t-0"
    >
      <SettingsProviderPreset
        :monogram="preset.icon"
        :name="preset.name"
        :description="preset.description"
        :docs-url="preset.docsUrl"
        :connected="connections.length > 0"
        :admin-only="adminOnly"
        :can-connect="canConnect && state.connecting !== preset.id"
        @connect="state.connecting = preset.id"
      />
      <SettingsProviderConnect
        v-if="state.connecting === preset.id"
        :preset="preset"
        :can-manage-global="canManageGlobal"
        :busy="!!state.busy"
        @submit="create"
        @cancel="state.connecting = undefined"
      />
      <template
        v-for="provider in connections"
        :key="provider.id"
      >
        <slot
          name="card"
          :provider="provider"
          :preset="preset"
          :fresh="state.fresh === provider.id"
        />
      </template>
    </div>
    <div
      v-if="$slots.rows"
      class="border-t border-default"
    >
      <slot name="rows" />
    </div>
    <div class="flex flex-col border-t border-default">
      <div class="flex items-center gap-3 px-3 py-2.5">
        <SettingsMonogram
          icon="plus"
          :dim="!groups.custom.length"
        />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="text-[12.5px] text-strong">{{ tt('Custom') }}</span>
          <span class="truncate text-[11.5px] text-muted">{{ customDescription }}</span>
        </span>
        <UiButton
          v-if="canAdd && !state.addingCustom"
          size="sm"
          @click="state.addingCustom = true"
        >
          <UiIcon
            name="plus"
            :size="12"
          />{{ tt('Add custom') }}
        </UiButton>
      </div>
      <slot
        v-if="state.addingCustom"
        name="custom"
        :busy="!!state.busy"
        :create="create"
        :cancel="() => state.addingCustom = undefined"
      >
        <SettingsProviderConnect
          :can-manage-global="canManageGlobal"
          :busy="!!state.busy"
          @submit="create"
          @cancel="state.addingCustom = undefined"
        />
      </slot>
      <template
        v-for="provider in groups.custom"
        :key="provider.id"
      >
        <slot
          name="card"
          :provider="provider"
          :fresh="state.fresh === provider.id"
        />
      </template>
    </div>
  </section>
</template>
