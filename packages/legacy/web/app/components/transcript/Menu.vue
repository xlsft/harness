<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
import { useImageActions } from '~/composables/transcript/useImageActions'
import type { IconName } from '~~/modules/ui/utils/icons'

const props = defineProps<{ root: HTMLElement | null, inline?: boolean }>()
const copy = useCopyText()
const images = useImageActions()
const state = ref<{
  point?: { x: number, y: number }
  items: { label: string, icon: IconName, run: () => Promise<unknown> }[]
  range?: Range
  busy?: string
}>({ items: [] })

const methods = {
  close() {
    state.value.point = undefined
    state.value.range = undefined
  },
  restore() {
    const range = state.value.range
    const selection = window.getSelection()
    if (!range || !selection?.isCollapsed || !props.root?.contains(range.commonAncestorContainer)) return
    selection.removeAllRanges()
    selection.addRange(range.cloneRange())
  },
  open(event: MouseEvent) {
    const target = event.target
    if (!(target instanceof Element) || target.closest('input, textarea, [contenteditable]')) return
    const items: typeof state.value.items = []
    const selection = window.getSelection()
    let range: Range | undefined
    if (selection?.rangeCount && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(target)
      && props.root?.contains(selection.getRangeAt(0).commonAncestorContainer)) {
      const text = selection.toString()
      if (text) {
        range = selection.getRangeAt(0).cloneRange()
        items.push({ label: tt('Copy selection'), icon: 'clipboard', run: () => copy(text, tt('Copied')) })
      }
    }
    const image = target.closest<HTMLImageElement>('img:not([data-favicon])')
    const source = image?.currentSrc || image?.src
    if (image && source) {
      const name = image.dataset.filename || image.alt
      items.push(
        { label: tt('Copy image'), icon: 'image', run: () => images.copy(source) },
        { label: tt('Save image'), icon: 'download', run: () => images.save(source, name) }
      )
    }
    const link = target.closest<HTMLAnchorElement>('a[href]')?.href
    if (link) items.push({ label: tt('Copy link'), icon: 'link', run: () => copy(link, tt('Copied')) })
    if (!image && !link && !target.closest('button')) {
      const code = target.closest('pre, code')
      if (code) {
        const block = code.cloneNode(true) as Element
        for (const number of block.querySelectorAll('.select-none')) number.remove()
        const text = block.textContent
        if (text) items.push({ label: tt('Copy code'), icon: 'code', run: () => copy(text, tt('Copied')) })
      } else if (!items.length) {
        const text = target.closest<HTMLElement>('p, li, td, th, h1, h2, h3, h4, h5, h6, .select-text')?.innerText
        if (text) items.push({ label: tt('Copy text'), icon: 'clipboard', run: () => copy(text, tt('Copied')) })
      }
    }
    if (!items.length) return
    event.preventDefault()
    if (state.value.busy) return
    state.value = { items, range, point: { x: event.clientX, y: event.clientY } }
  },
  async run(item: typeof state.value.items[number]) {
    if (state.value.busy) return
    state.value.busy = item.label
    try {
      await item.run()
    } finally {
      state.value.busy = undefined
      methods.close()
    }
  }
}

// WebKit can hide the native selection while the menu has keyboard focus.
watch(() => state.value.range, (range, _, cleanup) => {
  if (!range || !globalThis.CSS?.highlights || !globalThis.Highlight) return
  const highlight = new Highlight(range)
  CSS.highlights.set('transcript-selection', highlight)
  cleanup(() => {
    if (CSS.highlights.get('transcript-selection') === highlight) CSS.highlights.delete('transcript-selection')
  })
})

watch(() => props.root, (root, _, cleanup) => {
  if (!root) return
  root.addEventListener('contextmenu', methods.open)
  root.addEventListener('scroll', methods.close)
  cleanup(() => {
    root.removeEventListener('contextmenu', methods.open)
    root.removeEventListener('scroll', methods.close)
    methods.close()
  })
}, { immediate: true })
</script>

<template>
  <UiMenu
    v-if="state.point"
    :open="true"
    :point="state.point"
    :portal="!inline"
    :label="tt('Actions')"
    align="start"
    @update:open="!$event && methods.close()"
  >
    <UiMenuItem
      v-for="item in state.items"
      :key="item.label"
      :icon="state.busy === item.label ? 'loading' : item.icon"
      :disabled="!!state.busy"
      @focus="methods.restore"
      @mousedown.prevent
      @click="methods.run(item)"
    >
      {{ item.label }}
    </UiMenuItem>
  </UiMenu>
</template>
