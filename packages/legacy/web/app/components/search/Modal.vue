<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { resolveListIndex } from '~~/modules/ui/utils/navigation'
import { useSearchPalette } from '~/composables/navigation/useSearchPalette'
import { SEARCH_KINDS, type SearchKind } from '~/lib/search'

const props = defineProps<{ host?: Parameters<typeof useSearchPalette>[0] }>()
const { open, query, kind, groups, active, selectedKey, actions } = useSearchPalette(props.host)
const field = useTemplateRef<{ focus: () => void }>('field')
const list = useTemplateRef<HTMLElement>('list')
const SEARCH_LABELS: Record<SearchKind, string> = {
  all: tt('All'),
  sessions: tt('Sessions'),
  code: tt('Code'),
  projects: tt('Projects'),
  artifacts: tt('Artifacts')
}
const kinds = SEARCH_KINDS.filter(value => !props.host || (value !== 'code' && value !== 'projects'))
const tabs = kinds.map(value => ({ value, label: SEARCH_LABELS[value] }))

function chooseKind(value: SearchKind) {
  actions.chooseKind(value)
  nextTick(() => field.value?.focus())
}

function onKey(e: KeyboardEvent) {
  if (!open.value || e.isComposing || e.defaultPrevented) return
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    actions.move(e.key)
    nextTick(() => list.value?.querySelector('[data-search-active="true"]')?.scrollIntoView({ block: 'nearest' }))
  } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (!query.value || e.altKey)) {
    e.preventDefault()
    const i = kinds.indexOf(kind.value)
    const next = resolveListIndex(e.key, i, kinds.length)
    if (next !== undefined) chooseKind(kinds[next]!)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    actions.select()
  }
}

function toggleSearch(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || !event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (event.code !== 'KeyF' && event.key.toLowerCase() !== 'f') return
  event.preventDefault()
  if (!event.repeat) open.value = !open.value
}

onMounted(() => window.addEventListener('keydown', toggleSearch))
onBeforeUnmount(() => window.removeEventListener('keydown', toggleSearch))
</script>

<template>
  <UiModal
    :open="open"
    :label="tt('Search')"
    data-settings-controls
    placement="top"
    initial-focus="first"
    class="max-h-[70vh] w-[min(640px,100%)] overflow-hidden bg-default"
    @dismiss="open = false"
  >
    <div class="flex items-center gap-2 px-5 pt-4">
      <UiInput
        ref="field"
        v-model="query"
        type="search"
        icon="search"
        size="md"
        :placeholder="tt('Search')"
        :aria-label="tt('Search')"
        autocapitalize="off"
        autocorrect="off"
        spellcheck="false"
        class="min-w-0 flex-1 focus-within:ring-0!"
        @keydown="onKey"
      />
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        kbd="esc"
        @click="open = false"
      />
    </div>
    <UiTabs
      :model-value="kind"
      :tabs="tabs"
      :label="tt('Type')"
      class="border-b border-line px-4 py-3"
      @update:model-value="chooseKind"
    />
    <div
      ref="list"
      class="min-h-0 flex-1 overflow-y-auto px-2 py-2"
    >
      <template
        v-for="g in groups"
        :key="g.title"
      >
        <div class="px-3 pt-2 pb-1 text-[11.5px] text-muted">
          {{ g.title }}
        </div>
        <UiEmpty
          v-if="!g.items.length"
          class="px-3 py-2"
          :title="g.empty ?? tt('Nothing matches.')"
        />
        <button
          v-for="it in g.items"
          :key="it.key"
          type="button"
          :data-search-active="active === it"
          class="flex h-9 w-full items-center rounded-control gap-3 px-3 text-left text-[13px]"
          :class="active === it ? 'bg-raised text-strong' : 'text-toned hover:bg-hover'"
          @mousemove="selectedKey = it.key"
          @click="actions.select(it)"
        >
          <UiIcon
            :name="it.icon"
            class="shrink-0 text-muted"
          />
          <span class="min-w-0 truncate">{{ it.label }}</span>
          <span
            v-if="it.hint"
            class="min-w-0 flex-1 truncate text-[11.5px] text-dimmed"
          >{{ it.hint }}</span>
          <span
            v-else
            class="flex-1"
          />
          <UiIcon
            v-if="active === it"
            name="enter"
            :size="13"
            class="shrink-0 text-muted"
          />
        </button>
      </template>
      <UiEmpty
        v-if="!groups.length"
        class="px-3 py-6 text-center"
        :title="tt('Nothing matches.')"
      />
    </div>
    <div class="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-5 py-2.5 text-[11.5px] text-muted">
      <span class="flex items-center gap-1.5">{{ tt('Close') }} <UiKeys keys="escape" /></span>
      <span class="flex items-center gap-1.5">{{ tt('Change type') }} <UiKeys keys="arrowleft" /><UiKeys keys="arrowright" /></span>
      <span class="flex items-center gap-1.5">{{ tt('Open') }} <UiKeys keys="enter" /></span>
    </div>
  </UiModal>
</template>
