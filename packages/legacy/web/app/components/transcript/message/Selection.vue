<script setup lang="ts">
import AnnotationPreview from '~/components/transcript/message/AnnotationPreview.vue'
import type { Annotation } from '~/lib/session/annotations'
import { createPassageRange, resolvePassage, passages, type Passage } from '~/lib/session/passages'
import { useAnnotationsStore } from '~/stores/annotations.store'

const props = defineProps<{ root: HTMLElement | null, session: string, sideChat: boolean }>()
const annotations = useAnnotationsStore()
const { startSideChat } = useQuoteRequests()
const menu = useTemplateRef<HTMLElement>('menu')
const state = ref<{
  active?: { at?: { x: number, y: number }, index: number, quote: string, passage?: Passage, range?: Range, trigger?: HTMLElement }
  marks: { index: number, lines: DOMRect[], left: number, top: number }[]
  hover?: number
  height: number
  position?: { left: string, top: string }
}>({ marks: [], height: 0 })
const MARK_SIZE = 20
const MARK_GAP = 2
const locations = passages.restore(props.session)
let frame: number | undefined

const methods = {
  close() {
    const trigger = state.value.active?.trigger
    if (state.value.active) window.getSelection()?.removeAllRanges()
    state.value.active = undefined
    state.value.position = undefined
    trigger?.focus({ preventScroll: true })
    methods.schedule()
  },
  key(event: KeyboardEvent) {
    if (!state.value.active || menu.value?.contains(event.target as Node)) return
    if (event.key === 'Escape') methods.close()
    if (event.key !== 'Tab' || event.shiftKey) return
    event.preventDefault()
    menu.value?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
  },
  reply() {
    if (!state.value.active?.at || !enabled.value) return
    state.value.active.at = undefined
    state.value.position = undefined
    window.getSelection()?.removeAllRanges()
    methods.schedule()
  },
  scroll() {
    if (!state.value.active?.at) return methods.schedule()
    state.value.active = undefined
    state.value.position = undefined
  },
  collapse() {
    if (!state.value.active?.at || window.getSelection()?.toString().trim() || menu.value?.contains(document.activeElement)) return
    methods.close()
  },
  side() {
    if (state.value.active) startSideChat(state.value.active.quote)
    methods.close()
  },
  select(event: Event) {
    if (event instanceof PointerEvent && (event.button !== 0 || event.ctrlKey)) return
    if (event.target instanceof Node && menu.value?.contains(event.target)) return
    if (event instanceof KeyboardEvent && (!event.shiftKey || event.key === 'Shift')) return
    const selection = window.getSelection()
    const quote = selection?.toString().trim()
    const root = props.root
    if (!selection?.rangeCount || !quote || !root || (!enabled.value && !props.sideChat)) return
    const range = selection.getRangeAt(0).cloneRange()
    const node = range.commonAncestorContainer
    const element = node instanceof Element ? node : node.parentElement
    if (!element || !root.contains(element) || element.closest('input, textarea, [contenteditable]')) return
    const rect = range.getBoundingClientRect()
    if (!rect.width && !rect.height) return
    state.value.active = {
      at: { x: rect.left + rect.width / 2, y: rect.top },
      index: notes.value.length, quote, passage: resolvePassage(range), range
    }
  },
  dismiss(event: PointerEvent) {
    if (!state.value.active || menu.value?.contains(event.target as Node)) return
    if (state.value.active.at && (event.button === 2 || event.ctrlKey)) {
      state.value.active = undefined
      return
    }
    methods.close()
  },
  open(index: number, trigger: HTMLElement) {
    const note = notes.value[index]
    if (!note) return
    const location = locations[index]?.quote === note.quote ? locations[index] : undefined
    state.value.active = { ...location, index, quote: note.quote, trigger }
    state.value.position = undefined
    methods.schedule()
  },
  save(comment?: string) {
    const active = state.value.active
    if (!active || !enabled.value) return
    const { quote, index, passage, range } = active
    const next = [...notes.value]
    if (comment === undefined) {
      next.splice(index, 1)
      locations.splice(index, 1)
    } else {
      next[index] = { quote, comment }
      locations[index] = { quote, passage, range: passage ? undefined : range }
    }
    methods.close()
    annotations.update(next)
    passages.persist(props.session, locations)
  },
  range(index: number) {
    const root = props.root
    const active = state.value.active
    const location = active?.index === index ? active : locations[index]
    if (!location || !root || (active?.index !== index && location.quote !== notes.value[index]?.quote)) return
    if (location.passage) return createPassageRange(root, location.passage)
    if (location.range && root.contains(location.range.commonAncestorContainer)) return location.range
  },
  schedule() {
    frame ??= requestAnimationFrame(methods.measure)
  },
  measure() {
    frame = undefined
    const root = props.root
    if (!root) return
    const viewport = root.getBoundingClientRect()
    state.value.height = viewport.height
    const active = state.value.active
    const count = active && !active.at ? Math.max(notes.value.length, active.index + 1) : notes.value.length
    const marks: typeof state.value.marks = []
    for (let index = 0; index < count; index++) {
      const range = methods.range(index)
      if (!range) continue
      const lines = Array.from(range.getClientRects()).filter(rect => rect.width && rect.height)
        .map(rect => new DOMRect(rect.left - viewport.left, rect.top - viewport.top, rect.width, rect.height))
      const first = lines[0]
      if (!first || first.bottom < 0 || first.top > viewport.height) continue
      const edge = lines.findLast(line => Math.abs(line.top - first.top) < first.height / 2) ?? first
      const left = Math.max(MARK_SIZE / 2, Math.min(edge.right, viewport.width - MARK_SIZE / 2))
      let top = Math.max(0, first.top - MARK_SIZE)
      while (marks.some(mark => Math.abs(mark.left - left) < MARK_SIZE && Math.abs(mark.top - top) < MARK_SIZE)) {
        top += MARK_SIZE + MARK_GAP
      }
      marks.push({ index, lines, left, top })
    }
    state.value.marks = marks
    const index = active?.index
    if (index === undefined || active?.at || !menu.value) return
    const lines = marks.find(mark => mark.index === index)?.lines
    const rect = lines?.[0]
    const { offsetWidth: width, offsetHeight: height } = menu.value
    const anchor = active?.trigger?.getBoundingClientRect()
    const x = anchor ? anchor.left + anchor.width / 2 : viewport.left + (rect ? rect.left + rect.width / 2 : viewport.width / 2)
    const y = anchor?.top ?? viewport.top + (rect?.top ?? viewport.height / 2)
    const gap = 12
    const bottom = anchor?.bottom ?? (lines?.length ? viewport.top + Math.max(...lines.map(line => line.bottom)) : y)
    const below = bottom + gap
    const above = y - height - gap - (anchor ? 0 : MARK_SIZE)
    const top = above >= gap || below + height > window.innerHeight ? above : below
    const opening = !state.value.position
    state.value.position = {
      left: Math.max(gap, Math.min(x - width / 2, window.innerWidth - width - gap)) + 'px',
      top: Math.max(gap, Math.min(top, window.innerHeight - height - gap)) + 'px'
    }
    if (opening) nextTick(() => menu.value?.querySelector('input')?.focus({ preventScroll: true }))
  }
}

const enabled = computed<boolean>(() => annotations.session === props.session)
const notes = computed<Annotation[]>(() => enabled.value ? annotations.notes : [])
watch(menu, (element, _, cleanup) => {
  if (!element) return
  const resize = new ResizeObserver(methods.schedule)
  resize.observe(element)
  cleanup(() => resize.disconnect())
})
watch(() => annotations.edit, (request) => {
  if (request && enabled.value) methods.open(request.index, request.trigger)
})
watch(notes, (current, previous) => {
  if (enabled.value && !current.length && previous.length) passages.persist(props.session, [])
  if (state.value.active) methods.close()
  methods.schedule()
})
watch(() => props.root, (root, _, cleanup) => {
  if (!root) return
  const resize = new ResizeObserver(methods.schedule)
  resize.observe(root)
  if (root.firstElementChild) resize.observe(root.firstElementChild)
  const observer = new MutationObserver(() => {
    if (notes.value.length || state.value.active) methods.schedule()
  })
  observer.observe(root, { childList: true, subtree: true, characterData: true })
  window.addEventListener('scroll', methods.scroll, true)
  root.addEventListener('load', methods.schedule, true)
  document.addEventListener('selectionchange', methods.collapse)
  document.addEventListener('pointerup', methods.select)
  document.addEventListener('keyup', methods.select)
  document.addEventListener('keydown', methods.key)
  document.addEventListener('pointerdown', methods.dismiss, true)
  cleanup(() => {
    resize.disconnect()
    observer.disconnect()
    window.removeEventListener('scroll', methods.scroll, true)
    root.removeEventListener('load', methods.schedule, true)
    document.removeEventListener('selectionchange', methods.collapse)
    document.removeEventListener('pointerup', methods.select)
    document.removeEventListener('keyup', methods.select)
    document.removeEventListener('keydown', methods.key)
    document.removeEventListener('pointerdown', methods.dismiss, true)
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
  })
}, { immediate: true })
</script>

<template>
  <div
    class="pointer-events-none absolute inset-x-0 top-0 z-10 overflow-hidden"
    :style="{ height: state.height + 'px' }"
  >
    <template
      v-for="mark in state.marks"
      :key="mark.index"
    >
      <template v-if="state.active?.index === mark.index || state.hover === mark.index">
        <span
          v-for="(line, i) in mark.lines"
          :key="i"
          class="absolute bg-accent/30"
          :style="{ left: line.left + 'px', top: line.top + 'px', width: line.width + 'px', height: line.height + 'px' }"
        />
      </template>
      <UTooltip
        v-if="notes[mark.index]"
        :disabled="!!state.active"
        :delay-duration="200"
        :content="{ side: 'bottom', sideOffset: 6, collisionPadding: 12 }"
        :ui="{ content: 'h-auto max-w-80 rounded-box! p-3 whitespace-normal' }"
      >
        <UiButton
          variant="primary"
          :aria-label="tt('Annotation {0}', [mark.index + 1])"
          class="pointer-events-auto absolute h-5 min-w-5 px-1! -translate-x-1/2 justify-center rounded-chip outline outline-surface focus-visible:outline-accent active:brightness-95"
          :style="{ left: mark.left + 'px', top: mark.top + 'px' }"
          @mouseenter="state.hover = mark.index"
          @mouseleave="state.hover = undefined"
          @focus="state.hover = mark.index"
          @blur="state.hover = undefined"
          @click="annotations.open(mark.index, $event.currentTarget)"
        >
          {{ mark.index + 1 }}
        </UiButton>
        <template #content>
          <AnnotationPreview :note="notes[mark.index]!" />
        </template>
      </UTooltip>
    </template>
  </div>
  <Teleport to="body">
    <div
      v-if="state.active?.at"
      ref="menu"
      role="menu"
      :aria-label="tt('Selection')"
      class="fixed z-50 flex -translate-x-1/2 -translate-y-[calc(100%+8px)] overflow-hidden border border-accented bg-hover text-[12.5px] shadow-none"
      :style="{ left: `${state.active.at.x}px`, top: `${state.active.at.y}px` }"
      @keydown.esc.stop.prevent="methods.close"
    >
      <template v-if="sideChat">
        <button
          type="button"
          role="menuitem"
          class="min-h-8 rounded-none px-3 text-strong hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2! focus-visible:outline-accent"
          @click="methods.side"
        >
          {{ tt('Start a side chat') }}
        </button>
        <span
          v-if="enabled"
          class="h-4 w-px self-center bg-line"
        />
      </template>
      <button
        v-if="enabled"
        type="button"
        role="menuitem"
        class="min-h-8 rounded-none px-3 text-strong hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2! focus-visible:outline-accent"
        @click="methods.reply"
      >
        {{ tt('Reply') }}
      </button>
    </div>
    <div
      v-else-if="state.active && enabled"
      ref="menu"
      class="fixed z-50 w-96 max-w-11/12"
      :class="{ invisible: !state.position }"
      :style="state.position"
    >
      <TranscriptMessageComment
        :key="state.active.index"
        :editing="!!notes[state.active.index]"
        :comment="notes[state.active.index]?.comment ?? ''"
        @save="methods.save"
        @cancel="methods.close"
        @remove="methods.save()"
      />
    </div>
  </Teleport>
</template>
