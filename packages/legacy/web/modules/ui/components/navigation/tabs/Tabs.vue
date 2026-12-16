<script setup lang="ts" generic="T extends UiTab">
import type { UiTab } from '../../../types'
import { computed, nextTick, useTemplateRef, watch } from 'vue'

const props = defineProps<{
  label: string
  tabs: readonly T[]
  modelValue?: T['value']
  variant?: 'default' | 'workspace'
}>()
const emit = defineEmits<{
  'update:modelValue': [value: T['value']]
  'close': [value: T['value']]
  'doubleClick': [tab: T]
  'context': [tab: T, event: MouseEvent]
}>()

const list = useTemplateRef<HTMLElement>('list')
const selected = computed<number>(() => props.tabs.findIndex(tab => tab.value === props.modelValue))
const workspace = computed<boolean>(() => props.variant === 'workspace')

const methods = {
  reveal() {
    if (!workspace.value || !list.value) return
    const tab = list.value.children[selected.value]
    if (!tab) return
    // Scroll only this strip. scrollIntoView can also move the surrounding transcript.
    const bounds = list.value.getBoundingClientRect()
    const item = tab.getBoundingClientRect()
    if (item.left < bounds.left) list.value.scrollLeft += item.left - bounds.left
    else if (item.right > bounds.right) list.value.scrollLeft += item.right - bounds.right
  },
  focus(index: number) {
    list.value?.querySelectorAll<HTMLElement>('[role=tab]')[index]?.focus()
  },
  navigate(event: KeyboardEvent, index: number) {
    if (event.defaultPrevented || event.isComposing) return
    const length = props.tabs.length
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
        next = (index + length - 1) % length
        break
      case 'ArrowRight':
        next = (index + 1) % length
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = length - 1
        break
      case 'Delete':
        if (!workspace.value) return
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) methods.close(index)
        return
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
    methods.focus(next)
    emit('update:modelValue', props.tabs[next]!.value)
  },
  close(index: number) {
    emit('close', props.tabs[index]!.value)
    void nextTick(() => methods.focus(Math.max(0, selected.value)))
  }
}

watch(selected, methods.reveal, { flush: 'post' })
watch([list, workspace], ([element, enabled], _, cleanup) => {
  if (!element || !enabled) return
  const observer = new ResizeObserver(methods.reveal)
  observer.observe(element)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
</script>

<template>
  <div
    ref="list"
    role="tablist"
    :aria-label="label"
    class="flex min-w-0 text-xs"
    :class="workspace ? 'items-stretch overflow-x-auto' : 'flex-wrap gap-0.5'"
  >
    <div
      v-for="(tab, index) in tabs"
      :key="String(tab.value)"
      role="presentation"
      class="group flex items-stretch"
      :class="[
        workspace ? 'max-w-52 shrink-0 border-r border-b-2 border-line pr-2' : 'border',
        workspace && (selected === index ? 'border-b-accent bg-surface' : 'border-b-transparent'),
        !workspace && (selected === index ? 'border-line bg-raised' : 'border-transparent'),
        selected === index ? 'text-strong' : 'text-muted hover:text-strong'
      ]"
      @contextmenu="emit('context', tab, $event)"
    >
      <button
        type="button"
        role="tab"
        :aria-selected="selected === index"
        :tabindex="index === Math.max(0, selected) ? 0 : -1"
        :title="tab.title"
        class="flex min-w-0 items-center gap-2 whitespace-nowrap focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-accent"
        :class="workspace ? 'pl-3 pr-2' : 'px-3 py-1'"
        @click="emit('update:modelValue', tab.value)"
        @dblclick="emit('doubleClick', tab)"
        @keydown="methods.navigate($event, index)"
      >
        <slot :tab="tab">
          <slot
            name="leading"
            :tab="tab"
          />
          <span
            class="truncate"
            :class="{ italic: tab.preview }"
          >{{ tab.label }}</span>
          <span
            v-if="tab.count !== undefined"
            class="text-muted"
          >{{ tab.count }}</span>
          <span
            v-if="tab.status"
            :title="tab.status.title"
            class="shrink-0 text-[11px]"
            :class="{
              'text-muted': !tab.status.tone,
              'text-warn': tab.status.tone === 'warning',
              'text-bad': tab.status.tone === 'danger'
            }"
          >{{ tab.status.text }}</span>
        </slot>
      </button>
      <button
        v-if="workspace"
        type="button"
        :aria-label="tt('Close tab')"
        class="flex shrink-0 items-center justify-center hover:text-strong focus-visible:text-strong"
        :class="selected === index ? 'text-muted' : 'text-transparent group-hover:text-muted'"
        @click="methods.close(index)"
      >
        <UiIcon
          name="close"
          :size="11"
        />
      </button>
    </div>
  </div>
</template>
