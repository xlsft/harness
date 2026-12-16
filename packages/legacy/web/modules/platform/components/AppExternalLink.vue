<script setup lang="ts">
// Native anchors preserve browser modifiers. Desktop links always leave the webview.
import { isDesktop, openExternal } from '~~/modules/platform/desktop'

const props = defineProps<{ href: string, as?: 'a' | 'button' }>()

function open(e: MouseEvent) {
  if (!isDesktop()) return
  e.preventDefault()
  void openExternal(props.href)
}
</script>

<template>
  <button
    v-if="as === 'button'"
    type="button"
    @click="openExternal(href)"
  >
    <slot />
  </button>
  <a
    v-else
    :href="href"
    target="_blank"
    rel="noopener noreferrer"
    class="link inline-flex items-center gap-0.5 text-[11.5px]"
    @click="open"
  ><slot /><UiIcon
    name="arrow-up-right"
    :size="11"
  /></a>
</template>
