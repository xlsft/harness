<script setup lang="ts">
import type { MDCNode } from '@nuxtjs/mdc'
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
  // A bare URL at the streaming edge may still be growing. Render its chip,
  // but wait for the next node before requesting a preview of the destination.
  resolveTail(children: MDCNode[]): MDCNode[] {
    const last = children.at(-1)
    if (last?.type !== 'element') return children
    if (last.tag === 'a') {
      const label = last.children[0]
      if (label?.type !== 'text' || !/^(https?:\/\/|www\.)/i.test(label.value)) return children
      // MDC may still be showing the preceding parse while the next chunk arrives.
      const offset = state.value.markdown.lastIndexOf(label.value)
      const next = state.value.markdown[offset + label.value.length]
      if (offset < 0 || (next && /[\s>\]]/.test(next))) return children
      return [...children.slice(0, -1), { ...last, props: { ...last.props, incomplete: true } }]
    }
    const nested = methods.resolveTail(last.children)
    if (nested === last.children) return children
    return [...children.slice(0, -1), { ...last, children: nested }]
  },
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
        :body="chat && streaming ? { ...body, children: methods.resolveTail(body.children) } : body"
        :data="data"
        :components="chat ? { a: 'prose-chat-link' } : undefined"
        tag="div"
      />
    </MDC>
  </div>
</template>
