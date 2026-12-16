<script setup lang="ts">
import type { ProviderView } from '~/lib/providers/types'
import type { ModelInfo } from '~/lib/session/catalog'

const props = defineProps<{ providers: ProviderView[], label: string, fallback: string, disabled?: boolean }>()
const model = defineModel<string>({ required: true })
const session = useSessionStore()
const open = ref<boolean>()
const catalog = computed<ModelInfo[]>(() => {
  const known = new Map(session.models.filter(m => !m.local).map(m => [m.id, m]))
  return props.providers.filter(p => p.scope === 'global' && p.group === 'llm').flatMap(p => p.models.map(m => ({
    id: m.id, displayId: m.upstream, provider: p.id, providerName: p.name,
    displayName: m.name || m.upstream, contextWindow: m.contextWindow, price: known.get(m.id)?.price ?? ''
  })))
})
const selected = computed(() => catalog.value.find(item => item.id === model.value))
function pick(id: string) {
  if (!props.disabled) model.value = id
  open.value = undefined
}
</script>

<template>
  <UiMenu
    :open="!!open"
    size="xxl"
    :label="label"
    @update:open="open = $event || undefined"
  >
    <template #trigger>
      <button
        type="button"
        :disabled="disabled"
        :aria-label="label"
        :title="selected?.providerName"
        class="flex min-h-8 w-full items-center justify-between gap-2 rounded-control border border-accented bg-default px-3 text-xs text-strong hover:border-line focus-visible:border-accent aria-expanded:border-accent"
      >
        <span class="truncate">{{ selected?.displayName || model || fallback }}</span>
        <UiIcon
          name="down"
          :size="14"
          class="shrink-0 text-muted"
        />
      </button>
    </template>
    <ComposerModels
      :catalog="catalog"
      :selected="model"
      :scope="{ kind: 'server' }"
      @pick="pick"
    >
      <UiMenuItem
        role="menuitemradio"
        reserve
        :checked="!model"
        @click="pick('')"
      >
        {{ fallback }}
      </UiMenuItem>
    </ComposerModels>
  </UiMenu>
</template>
