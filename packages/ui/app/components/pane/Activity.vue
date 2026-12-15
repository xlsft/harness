<script setup lang="ts" generic="T extends TaskVM | SubagentVM">
import { computed, ref } from 'vue'
import type { SubagentVM, TaskVM, WorkflowVM } from '~/lib/session/types'
import type { PanelControls } from '~~/modules/ui/components/layout/panel/Panel.vue'
import type { IconName } from '~~/modules/ui/utils/icons'

const props = defineProps<{
  title: string
  controls?: PanelControls
  empty: { title: string, description: string, icon: IconName }
  items: T[]
  workflows?: WorkflowVM[]
  stopLabel?: string
  expandLabel?: string
  multiple?: boolean
}>()
const emit = defineEmits<{ stop: [item: T] }>()

const state = ref<{
  cleared: Set<string>
  clearedWorkflows: Set<string>
  expanded: Map<string, boolean>
  collapsed?: boolean
}>({
  cleared: new Set(),
  clearedWorkflows: new Set(),
  expanded: new Map()
})

const methods = {
  isRunning(item: T): boolean {
    // Only SubagentVM has the queued state.
    return item.state === 'running' || item.state === 'queued'
  },
  clearFinished() {
    for (const item of finished.value) {
      state.value.cleared.add(item.id)
      state.value.expanded.delete(item.id)
    }
    for (const workflow of workflows.value) {
      if (workflow.state !== 'running') state.value.clearedWorkflows.add(workflow.id)
    }
  },
  // Task cards can stay open together. The first running task is open until toggled.
  isOpen(item: T): boolean {
    return state.value.expanded.get(item.id) ?? (!!props.multiple && running.value[0]?.id === item.id)
  },
  toggle(item: T) {
    const open = !methods.isOpen(item)
    if (!props.multiple) state.value.expanded.clear()
    state.value.expanded.set(item.id, open)
  }
}

const running = computed<T[]>(() => props.items.filter(methods.isRunning))
const finished = computed<T[]>(() => props.items.filter(item => !methods.isRunning(item) && !state.value.cleared.has(item.id)))
const groups = computed<{ active: boolean, rows: T[] }[]>(() => [
  { active: true, rows: running.value },
  { active: false, rows: finished.value }
])
const workflows = computed<WorkflowVM[]>(() => props.workflows?.filter(w => w.state === 'running' || !state.value.clearedWorkflows.has(w.id)) ?? [])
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
      v-if="!running.length && !finished.length && !workflows.length && !$slots.graph"
      v-bind="empty"
      class="min-h-0 flex-1 justify-center overflow-auto px-6"
    />
    <div
      v-else
      class="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-3"
    >
      <slot
        name="workflows"
        :workflows="workflows"
      />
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
          name="graph"
        />
      </template>
    </div>
  </UiPanel>
</template>
