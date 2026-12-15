<script setup lang="ts" generic="T extends { id: string }">
import { computed, ref } from 'vue'
import type { PanelControls } from '../../../types'
import type { IconName } from '../../../utils/icons'

const props = defineProps<{
  title: string
  controls?: PanelControls
  empty: { title: string, description: string, icon: IconName }
  items: T[]
  isRunning: (item: T) => boolean
  stopLabel?: string
  expandLabel?: string
  multiple?: boolean
}>()
const emit = defineEmits<{ stop: [item: T], clear: [] }>()

const state = ref<{
  cleared: Set<string>
  expanded: Map<string, boolean>
  collapsed?: boolean
}>({
  cleared: new Set(),
  expanded: new Map()
})

const methods = {
  clearFinished() {
    for (const item of finished.value) {
      state.value.cleared.add(item.id)
      state.value.expanded.delete(item.id)
    }
    emit('clear')
  },
  isOpen(item: T): boolean {
    return state.value.expanded.get(item.id) ?? (!!props.multiple && running.value[0]?.id === item.id)
  },
  toggle(item: T) {
    const open = !methods.isOpen(item)
    if (!props.multiple) state.value.expanded.clear()
    state.value.expanded.set(item.id, open)
  }
}

const running = computed<T[]>(() => props.items.filter(props.isRunning))
const finished = computed<T[]>(() => props.items.filter(item => !props.isRunning(item) && !state.value.cleared.has(item.id)))
const groups = computed<{ active: boolean, rows: T[] }[]>(() => [
  { active: true, rows: running.value },
  { active: false, rows: finished.value }
])
</script>

<template>
  <UiPanel
    :label="title"
    :controls="controls"
    :title="title"
  >
    <template #actions>
      <UiIconButton
        :size="30"
        icon="trash"
        :label="tt('Clear finished')"
        @click="methods.clearFinished"
      />
    </template>
    <UiEmpty
      v-if="!running.length && !finished.length && !$slots.before && !$slots.afterRunning"
      v-bind="empty"
      variant="panel"
    />
    <div
      v-else
      class="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-3"
    >
      <slot name="before" />
      <template
        v-for="{ active, rows } in groups"
        :key="String(active)"
      >
        <div
          v-if="active"
          class="px-0.5 pt-0.5 pb-1 text-xs text-muted"
        >
          {{ tt('Running') }} <span class="text-strong">{{ running.length }}</span>
        </div>
        <button
          v-else-if="finished.length"
          type="button"
          :aria-expanded="!state.collapsed"
          class="flex items-center gap-1.5 px-0.5 pt-3.5 pb-1 text-left text-xs text-muted"
          @click="state.collapsed = state.collapsed ? undefined : true"
        >
          <UiIcon
            :name="!state.collapsed ? 'down' : 'right'"
            :size="11"
          />{{ tt('Finished') }} <span class="text-strong">{{ finished.length }}</span>
        </button>
        <template v-if="active || !state.collapsed">
          <div
            v-for="item in rows"
            :key="item.id"
            class="shrink-0 border bg-surface"
            :class="active ? 'border-line' : 'border-muted'"
          >
            <div
              class="flex items-center gap-2 pr-2 pl-2.5 text-[12.5px]"
              :class="active ? 'h-[38px]' : 'h-[34px]'"
            >
              <button
                type="button"
                :aria-expanded="methods.isOpen(item)"
                :aria-label="active ? expandLabel : undefined"
                class="flex h-full min-w-0 flex-1 items-center gap-2 text-left"
                @click="methods.toggle(item)"
              >
                <UiIcon
                  :name="methods.isOpen(item) ? 'down' : 'right'"
                  :size="12"
                  class="text-muted"
                />
                <slot
                  name="summary"
                  :item="item"
                  :running="active"
                />
              </button>
              <UiIconButton
                v-if="active && stopLabel"
                variant="outline"
                :size="24"
                :icon-size="12"
                icon="stop"
                :label="stopLabel"
                @click="emit('stop', item)"
              />
            </div>
            <slot
              :item="item"
              :open="methods.isOpen(item)"
              :running="active"
            />
          </div>
        </template>
        <slot
          v-if="active"
          name="afterRunning"
        />
      </template>
    </div>
  </UiPanel>
</template>
