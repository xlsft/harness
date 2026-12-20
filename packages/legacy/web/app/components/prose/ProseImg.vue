<script setup lang="ts">
import { createFilePreview } from '~/lib/files/preview'
import type { Ref } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { useMarkdownStore } from '~/stores/markdown.store'

const props = withDefaults(defineProps<{ src?: string, alt?: string }>(), { src: '', alt: '' })

// Only a transcript may authorize local reads. Other Markdown views have no session.
const sessionId = inject<Ref<string | null>>('md-session-id', ref<string | null>(null))
const { open: openImage } = useImageViewer()
const markdown = useMarkdownStore()
const connection = useConnectionStore()
const state = ref<{ shown?: string, failed?: boolean }>({})

function preview(event: MouseEvent) {
  if (!sessionId.value || !state.value.shown) return
  event.preventDefault()
  event.stopPropagation()
  openImage(state.value.shown)
}

const path = computed<string | undefined>(() => {
  if (!props.src.startsWith('file://')) return props.src
  try {
    return decodeURIComponent(props.src.slice('file://'.length))
  } catch {
    return undefined
  }
})

watch([() => props.src, sessionId, () => connection.version], async ([src, id, version], _, cleanup) => {
  if (/^(https?:|data:|blob:)/i.test(src)) {
    state.value = { shown: src }
    return
  }
  if (!path.value || !id || !version) {
    state.value = { failed: true }
    return
  }

  state.value = {}
  const preview = createFilePreview(cleanup)
  try {
    const blob = await markdown.image(id, path.value)
    if (!preview.active) return
    state.value.shown = preview.url(blob)
  } catch {
    if (preview.active) state.value.failed = true
  }
}, { immediate: true })
</script>

<template>
  <span
    v-if="state.failed"
    class="md-img-broken"
    :title="src"
  >
    <UiIcon
      name="image"
      :size="13"
    />
    <span>{{ alt || path?.split('/').filter(Boolean).pop() || src }}</span>
  </span>
  <component
    :is="sessionId ? 'button' : 'span'"
    v-else-if="state.shown"
    :type="sessionId ? 'button' : undefined"
    :aria-label="sessionId ? tt('Open image') : undefined"
    :class="sessionId ? 'block w-fit max-w-full cursor-zoom-in focus-visible:outline focus-visible:outline-accent' : 'contents'"
    @click="preview"
  >
    <img
      :src="state.shown"
      :data-filename="path?.startsWith('data:') || path?.startsWith('blob:') ? undefined : path?.split(/[?#]/)[0]?.split('/').pop()"
      :alt="alt"
      :title="alt"
      loading="lazy"
    >
  </component>
</template>
