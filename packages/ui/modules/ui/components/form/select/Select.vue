<script setup lang="ts">
/** A string value with a visible label and optional hint or category. */
export interface UiSelectOption {
  value: string
  label: string
  hint?: string
  group?: string
}

const props = defineProps<{
  options: UiSelectOption[]
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
}>()
const model = defineModel<string>({ default: '' })

const SELECT_FILTER_THRESHOLD = 9
const state = ref<{ open?: boolean, query?: string }>({})

function pick(value: string) {
  model.value = value
  state.value.open = undefined
}

const current = computed<UiSelectOption | undefined>(() => props.options.find(option => option.value === model.value))
const groups = computed<{ title: string, options: UiSelectOption[] }[]>(() => {
  const query = state.value.query?.trim().toLowerCase()
  const groups = new Map<string, UiSelectOption[]>()
  for (const option of props.options) {
    if (query && !`${option.label} ${option.hint ?? ''} ${option.group ?? ''}`.toLowerCase().includes(query)) continue
    const title = option.group ?? ''
    const options = groups.get(title)
    if (options) options.push(option)
    else groups.set(title, [option])
  }
  return Array.from(groups, ([title, options]) => ({ title, options }))
})

watch(() => state.value.open, (open) => {
  if (!open) state.value.query = undefined
})
</script>

<template>
  <UPopover
    :open="!!state.open"
    :content="{ side: 'bottom', align: 'start', sideOffset: 4 }"
    :disabled="disabled"
    @update:open="state.open = $event || undefined"
  >
    <button
      type="button"
      :aria-label="ariaLabel"
      :disabled="disabled"
      class="flex h-8 w-full min-w-0 items-center gap-2 border bg-default px-2.5 text-left text-[12.5px] outline-none disabled:opacity-60"
      :class="state.open ? 'border-accent' : 'border-accented hover:border-line focus-visible:border-accent'"
    >
      <span
        class="min-w-0 flex-1 truncate"
        :class="current ? 'text-strong' : 'text-muted'"
      >{{ current?.label ?? placeholder ?? tt('Choose…') }}</span>
      <span
        v-if="current?.hint"
        class="max-w-[45%] shrink-0 truncate text-[11.5px] text-muted"
      >{{ current.hint }}</span>
      <UiIcon
        name="down"
        :size="12"
        class="shrink-0 text-muted"
      />
    </button>
    <template #content>
      <div
        role="listbox"
        :aria-label="ariaLabel"
        class="w-(--reka-popover-trigger-width) min-w-[220px] overflow-hidden border border-accented bg-hover text-[12.5px]"
      >
        <label
          v-if="options.length >= SELECT_FILTER_THRESHOLD"
          class="flex h-8 items-center gap-2 border-b border-default px-2.5 text-muted"
        >
          <UiIcon
            name="search"
            :size="13"
          />
          <input
            v-model="state.query"
            :placeholder="tt('Filter')"
            :aria-label="tt('Filter options')"
            class="min-w-0 flex-1 bg-transparent text-strong outline-none placeholder:text-muted"
          >
        </label>
        <div class="max-h-[280px] overflow-y-auto py-1">
          <template
            v-for="g in groups"
            :key="g.title"
          >
            <div
              v-if="g.title"
              class="px-2.5 pt-2 pb-1 text-[11px] text-muted"
            >
              {{ g.title }}
            </div>
            <button
              v-for="o in g.options"
              :key="o.value"
              type="button"
              role="option"
              :aria-selected="o.value === model"
              class="flex min-h-8 w-full text-left cursor-pointer items-center gap-2 border-l-2 pr-2.5 pl-[8px]"
              :class="o.value === model ? 'border-accent bg-raised text-strong' : 'border-transparent text-toned hover:bg-raised hover:text-strong'"
              @click="pick(o.value)"
            >
              <span class="min-w-0 flex-1 truncate">{{ o.label }}</span>
              <span
                v-if="o.hint"
                class="max-w-[45%] shrink-0 truncate text-[11px] text-muted"
                :title="o.hint"
              >{{ o.hint }}</span>
            </button>
          </template>
          <p
            v-if="!groups.length"
            class="m-0 px-2.5 py-3 text-center text-muted"
          >
            {{ tt('Nothing matches.') }}
          </p>
        </div>
      </div>
    </template>
  </UPopover>
</template>
