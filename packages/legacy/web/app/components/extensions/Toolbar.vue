<script setup lang="ts">
import type { FilterMenu, ExtensionType, ExtensionView } from '~/lib/extensions/types'

const props = defineProps<{
  scoped?: boolean
  type: ExtensionType
  view: ExtensionView
  selected: ExtensionType | 'all' | 'added'
  count: number
  filters: FilterMenu[]
  filterValues: Record<string, string>
  sortOptions: { value: string, label: string }[]
}>()
const emit = defineEmits<{ select: [ExtensionType | 'all' | 'added'], filter: [string, string] }>()
const query = defineModel<string>('query', { default: '' })
const sort = defineModel<string>('sort', { default: '' })
const tabs = computed(() => [
  { value: 'all', label: tt('All') },
  { value: 'connectors', label: tt('Apps') },
  { value: 'skills', label: tt('Skills') },
  { value: 'plugins', label: tt('Kits') },
  { value: 'added', label: props.count ? tt('Added {0}', [props.count]) : tt('Added') }
] as const)
const active = computed(() => props.filters.filter(f => props.filterValues[f.key]).length)
</script>

<template>
  <div
    data-extensions-toolbar
    class="flex flex-wrap items-center gap-x-2 gap-y-2"
  >
    <UiInput
      v-model="query"
      icon="search"
      type="search"
      :aria-label="tt('Search')"
      :placeholder="tt('Search apps, skills or tasks…')"
      spellcheck="false"
      class="mb-1 w-full"
    />
    <UiTabs
      v-if="view !== 'yours'"
      :model-value="selected"
      :tabs="tabs"
      :label="tt('What to show')"
      @update:model-value="emit('select', $event)"
    />
    <div
      v-if="sortOptions.length || scoped || view === 'yours'"
      class="ml-auto flex items-center gap-2"
    >
      <UiMenu
        v-if="filters.length && (scoped || view === 'yours')"
        :label="tt('Filter')"
      >
        <template #trigger>
          <button
            type="button"
            :aria-label="tt('Filter')"
            class="relative flex size-7 cursor-pointer items-center justify-center text-muted hover:text-strong"
            :class="active > 0 && 'text-accent'"
          >
            <UiIcon
              name="filter"
              :size="15"
            />
            <span
              v-if="active"
              class="absolute top-0.5 right-0.5 size-1.5 bg-accent"
            />
          </button>
        </template>
        <template
          v-for="(f, i) in filters"
          :key="f.key"
        >
          <div
            v-if="i"
            class="my-1 h-px bg-line-strong"
          />
          <div class="px-[11px] py-1 text-[11px] text-muted">
            {{ f.title }}
          </div>
          <UiMenuItem
            v-for="o in f.options"
            :key="o.value"
            role="menuitemradio"
            :checked="filterValues[f.key] === o.value"
            reserve
            @click="emit('filter', f.key, o.value)"
          >
            {{ o.label }}
          </UiMenuItem>
        </template>
      </UiMenu>

      <UiMenu
        v-if="sortOptions.length"
        :label="tt('Sort')"
        size="sm"
      >
        <template #trigger>
          <button
            type="button"
            :aria-label="tt('Sort')"
            class="flex h-8 cursor-pointer items-center gap-2 rounded-control border border-line bg-default px-3 text-xs text-toned hover:text-strong"
          >
            {{ sortOptions.find(option => option.value === sort)?.label }}
            <UiIcon
              name="down"
              :size="15"
            />
          </button>
        </template>
        <UiMenuItem
          v-for="o in sortOptions"
          :key="o.value"
          role="menuitemradio"
          :checked="sort === o.value"
          reserve
          @click="sort = o.value"
        >
          {{ o.label }}
        </UiMenuItem>
      </UiMenu>
    </div>
  </div>
</template>
