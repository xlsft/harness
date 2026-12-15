<script setup lang="ts">
import type { Ref } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { useMarkdownStore } from '~/stores/markdown.store'

const props = withDefaults(defineProps<{ src?: string, alt?: string }>(), { src: '', alt: '' })

// Only a transcript may authorize local reads. Other Markdown views have no session.
const sessionId = inject<Ref<string | null>>('md-session-id', ref<string | null>(null))
const markdown = useMarkdownStore()
const connection = useConnectionStore()
const state = ref<{ shown?: string, failed?: boolean }>({})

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
  let active = true
  let url: string | undefined
  cleanup(() => {
    active = false
    if (url) URL.revokeObjectURL(url)
  })
  try {
    const blob = await markdown.image(id, path.value)
    if (!active) return
    url = URL.createObjectURL(blob)
    state.value.shown = url
  } catch {
    if (active) state.value.failed = true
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
  <img
    v-else-if="state.shown"
    :src="state.shown"
    :alt="alt"
    :title="alt"
    loading="lazy"
  >
</template>
