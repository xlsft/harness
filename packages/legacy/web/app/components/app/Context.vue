<script setup lang="ts">
import type { SessionMeta } from '~/lib/session/types'
import { useConversationMenu } from '~/composables/transcript/useConversationMenu'
import { useCodeActions } from '~/composables/transcript/useCodeActions'
import { useLinkActions } from '~/composables/platform/useLinkActions'
import { useCopyText } from '~/composables/platform/useCopyText'
import { useImageMenu } from '~/composables/transcript/useImageMenu'
import { useImageActions } from '~/composables/transcript/useImageActions'
import * as Context from '~/lib/context'
import { useWorkMenu } from '~/composables/files/useWorkMenu'
import { useEditActions } from '~/composables/platform/useEditActions'

const props = defineProps<{ root?: HTMLElement | null, inline?: boolean, session?: SessionMeta, bottom?: () => void }>()
const toast = useToast()
const work = useWorkMenu()
const edit = useEditActions()
const copy = useCopyText()
const linkActions = useLinkActions()
const conversation = props.session && props.bottom ? useConversationMenu(() => props.session!, props.bottom) : undefined
const codeActions = props.session ? useCodeActions() : undefined
const images = useImageActions()
const gallery = props.session ? useImageMenu(images) : undefined
const state = ref<{
  point?: { x: number, y: number }
  items: Context.Item[]
  field?: boolean
  range?: Range
  expanded?: Context.Item
  busy?: string
}>({ items: [] })

const methods = {
  close() {
    if (state.value.point) state.value = { items: [] }
  },
  restore() {
    const range = state.value.range
    const selection = window.getSelection()
    if (!range || !selection?.isCollapsed || !range.commonAncestorContainer.isConnected) return
    selection.removeAllRanges()
    selection.addRange(range.cloneRange())
  },
  open(event: MouseEvent) {
    const target = event.target
    if (!(target instanceof Element)) return
    const commands = Context.resolveContext(event)
    const field = !commands && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
    if (field && (target.type === 'password' || target !== document.activeElement)) return
    const items: typeof state.value.items = []
    const selection = window.getSelection()
    let range: Range | undefined
    if (!field && selection?.rangeCount && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(target)
      && (!props.root || props.root.contains(selection.getRangeAt(0).commonAncestorContainer))) {
      range = selection.getRangeAt(0).cloneRange()
    }
    const text = field ? target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0) : range && selection?.toString()
    if (text) items.push({ label: tt('Copy selection'), icon: 'copy', kbd: 'meta+c', run: () => copy(text, tt('Copied')) })
    if (field) items.push(...edit.field(target, text))
    if (text && !field) {
      if (conversation) items.push(...conversation.selection(text))
      items.push(edit.search(text))
    }
    const image = props.root && target.closest<HTMLImageElement>('img:not([data-favicon])')
    const source = image?.currentSrc || image?.src
    if (image && source) {
      const name = image.dataset.filename || image.alt
      items.push(
        { label: tt('Copy image'), icon: 'image', run: () => images.copy(source) },
        { label: tt('Save image'), icon: 'download', run: () => images.save(source, name) }
      )
      if (gallery && props.session) items.push(...gallery.items(props.session.id, source, name, props.inline))
    }
    const link = target.closest<HTMLAnchorElement>('a[href]')
    if (link) items.push(...linkActions(link))
    if (props.root && !image && !link && !target.closest('button, input, textarea, [contenteditable]')) {
      const code = target.closest<HTMLElement>('pre, code')
      if (code) {
        const file = code.tagName === 'CODE' && !code.closest('pre') && code.textContent?.trim().match(/^((?:\.{0,2}\/|[\w.-]+\/)[^\s:]+\.\w+)(?::(\d+))?$/)
        if (file) items.push(...work.file(file[1]!, Number(file[2] ?? 0)))
        const block = code.cloneNode(true) as Element
        for (const number of block.querySelectorAll('.select-none')) number.remove()
        const text = block.textContent
        if (text) items.push({ label: tt('Copy code'), icon: 'code', run: () => copy(text, tt('Copied')) })
        if (text && props.session && codeActions) items.push(...codeActions(props.session, text, code.dataset.language, code.dataset.filename))
      } else if (!commands && !items.length) {
        const text = target.closest<HTMLElement>('p, li, td, th, h1, h2, h3, h4, h5, h6, .select-text')?.innerText
        if (text) items.push({ label: tt('Copy text'), icon: 'clipboard', run: () => copy(text, tt('Copied')) })
      }
    }
    if (!field && !image && !link) {
      const { items: actions, tools } = work.resolve(event, text)
      if (tools && conversation) actions.push(conversation.toggle())
      if (actions.length) items.push(...actions)
    }
    if (commands && text && conversation) items.push({ label: tt('Message actions'), icon: 'more', divider: true, children: commands })
    else if (commands) items.push(...commands)
    if (!items.length && conversation && (target === props.root || target.hasAttribute('data-transcript-body'))) items.push(...conversation.background())
    if (!items.length) return
    event.preventDefault()
    event.stopPropagation()
    if (state.value.busy) return
    state.value = { items, range, field: field || undefined, point: { x: event.clientX, y: event.clientY } }
  },
  expand(item: Context.Item, visible: boolean) {
    if (visible) state.value.expanded = item
    else if (state.value.expanded === item) state.value.expanded = undefined
  },
  scroll(event: Event) {
    if (event.target instanceof Element && event.target.closest('[role="menu"]')) return
    methods.close()
  },
  async run(item: typeof state.value.items[number]) {
    if (state.value.busy) return
    const menu = state.value
    menu.busy = item.label
    try {
      await item.run?.()
    } catch {
      toast.add({ title: tt('Could not complete this action'), color: 'error' })
    } finally {
      if (state.value === menu) methods.close()
    }
  }
}

watch(() => props.root === undefined ? document.documentElement : props.root, (root, _, cleanup) => {
  if (!root) return
  root.addEventListener('contextmenu', methods.open)
  root.addEventListener('scroll', methods.scroll, true)
  cleanup(() => {
    root.removeEventListener('contextmenu', methods.open)
    root.removeEventListener('scroll', methods.scroll, true)
    methods.close()
  })
}, { immediate: true })
</script>

<template>
  <UiMenu
    v-if="state.point"
    :key="state.point.x + '/' + state.point.y"
    :open="true"
    :point="state.point"
    :preserve-focus="!!state.range || !!state.field"
    :portal="!inline"
    :label="tt('Actions')"
    align="start"
    @update:open="!$event && methods.close()"
  >
    <template
      v-for="item in state.items"
      :key="item.label"
    >
      <div
        v-if="item.divider"
        class="my-1 h-px bg-line-strong"
      />
      <UiMenu
        v-if="item.children"
        :open="state.expanded === item"
        :label="item.label"
        :submenu="{ icon: item.icon, title: item.disabled, disabled: !!state.busy || !!item.disabled, danger: item.danger }"
        @update:open="methods.expand(item, $event)"
      >
        <UiMenuItem
          v-for="child in item.children"
          :key="child.label"
          :icon="state.busy === child.label ? 'loading' : child.icon"
          :kbd="child.kbd"
          :danger="child.danger"
          :title="child.disabled"
          :disabled="!!state.busy || !!child.disabled"
          @focus="methods.restore"
          @mousedown.prevent
          @click="methods.run(child)"
        >
          {{ child.label }}
        </UiMenuItem>
      </UiMenu>
      <UiMenuItem
        v-else
        :icon="state.busy === item.label ? 'loading' : item.icon"
        :kbd="item.kbd"
        :danger="item.danger"
        :title="item.disabled"
        :disabled="!!state.busy || !!item.disabled"
        @focus="methods.restore"
        @mousedown.prevent
        @click="methods.run(item)"
      >
        {{ item.label }}
      </UiMenuItem>
    </template>
  </UiMenu>
  <ComposerAttachmentPreview
    v-if="gallery?.state.value"
    :file="gallery.state.value.file"
    :url="gallery.state.value.url"
    annotate
    @save="gallery.save"
    @close="gallery.close"
  />
</template>
