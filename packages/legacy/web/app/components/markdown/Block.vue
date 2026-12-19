<script setup lang="ts">
import { useStream } from '~/composables/transcript/useStream'
import { onBeforeUnmount, ref, watch } from 'vue'

const props = withDefaults(defineProps<{ text: string, chat?: boolean, streaming?: boolean }>(), { streaming: false })
// MDC keys its cache on the first value by default: two messages that start alike while streaming would share one result.
const cacheKey = `md-${useId()}`
useStream(() => props.streaming)
const { mathFont } = useAppearance()
const state = ref<{ markdown: string }>({ markdown: prepareMath(props.text) })
let frame: number | undefined

const methods = {
  render() {
    frame = undefined
    state.value.markdown = prepareMath(props.text)
  },
  cancel() {
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
  }
}

const parserOptions = computed(() => ({
  rehype: { plugins: { 'rehype-math': { instance: rehypeMath, options: { font: mathFont.value } } } }
}))

watch([() => props.text, () => props.streaming], () => {
  if (!props.streaming) {
    methods.cancel()
    methods.render()
    return
  }
  frame ??= requestAnimationFrame(methods.render)
})
onBeforeUnmount(methods.cancel)
</script>

<template>
  <div
    ref="stream"
    class="md-body select-text"
  >
    <MDC
      :key="mathFont"
      v-slot="{ body, data }"
      :value="state.markdown"
      :cache-key="`${cacheKey}-${mathFont}`"
      :parser-options="parserOptions"
    >
      <MDCRenderer
        v-if="body"
        :body="body"
        :data="data"
        :components="chat && !streaming ? { a: 'prose-chat-link' } : undefined"
        tag="div"
      />
    </MDC>
  </div>
</template>
