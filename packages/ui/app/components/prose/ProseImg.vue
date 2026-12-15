<script setup lang="ts">
import { useFilesStore } from '~/stores/files.store'
import { useConnectionStore } from '~/stores/connection.store'
// Markdown images. Remote and data URLs render as they are. A local path (absolute, file:// or relative to the
// session's directory) is read through the session's ReadSentFile — the webview cannot open files — and shown from a
// blob URL; a failed read shows a compact chip instead of a broken frame. Sizes are capped by `md-body` (main.css).
import type { Ref } from 'vue'

const props = withDefaults(defineProps<{ src?: string, alt?: string }>(), { src: '', alt: '' })

// Provided by Transcript; without it (artifact and file viewers) only remote images render.
const sessionId = inject<Ref<string | null>>('md-session-id', ref(null))
const files = useFilesStore()
const connection = useConnectionStore()

// 10 MB: larger files are for SendUserFile, not for the transcript.
const MAX_BYTES = 10 << 20
// Blob URLs by session and path: the transcript re-creates this component on every streaming update, and the file
// must not be re-read each time. The oldest entry goes when the cache is full.
const CACHE_MAX = 32
const cache = new Map<string, Promise<string>>()

const remote = computed(() => /^(https?:|data:|blob:)/i.test(props.src))
const path = computed(() => props.src.startsWith('file://') ? decodeURIComponent(props.src.slice('file://'.length)) : props.src)
const name = computed(() => path.value.split('/').filter(Boolean).pop() ?? path.value)

const shown = ref('')
const failed = ref(false)

let token = 0
async function load() {
  const my = ++token
  failed.value = false
  if (remote.value) {
    shown.value = props.src
    return
  }
  shown.value = ''
  const id = sessionId.value
  if (!id || !connection.version) {
    failed.value = true
    return
  }
  const key = `${connection.version}:${id}\n${path.value}`
  try {
    let entry = cache.get(key)
    if (!entry) {
      entry = files.readSentFile(id, path.value).then((r) => {
        if (r.bytes.length > MAX_BYTES) throw new Error(`${path.value} is larger than ${MAX_BYTES >> 20} MB`)
        return URL.createObjectURL(new Blob([r.bytes], { type: r.mime || 'image/png' }))
      })
      cache.set(key, entry)
      entry.catch(() => cache.delete(key))
      if (cache.size > CACHE_MAX) {
        const oldest = cache.keys().next().value!
        cache.get(oldest)?.then(u => URL.revokeObjectURL(u), () => {})
        cache.delete(oldest)
      }
    }
    const url = await entry
    if (my === token) shown.value = url
  } catch {
    if (my === token) failed.value = true
  }
}
watch([path, remote, sessionId, () => connection.version], load, { immediate: true })
</script>

<template>
  <span
    v-if="failed"
    class="md-img-broken"
    :title="src"
  >
    <UiIcon
      name="image"
      :size="13"
    />
    <span>{{ alt || name }}</span>
  </span>
  <img
    v-else-if="shown"
    :src="shown"
    :alt="alt"
    :title="alt"
    loading="lazy"
  >
</template>
