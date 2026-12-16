<script setup lang="ts">
const props = withDefaults(defineProps<{ text: string, streaming?: boolean }>(), { streaming: false })
// MDC keys its cache on the first value by default: two messages that start alike while streaming would share one result.
const cacheKey = `md-${useId()}`
const value = computed(() => prepareMath(props.text))
const { mathFont } = useAppearance()
const parserOptions = computed(() => ({
  rehype: { plugins: { 'rehype-math': { instance: rehypeMath, options: { font: mathFont.value } } } }
}))
</script>

<template>
  <div class="md-body select-text">
    <MDC
      :key="mathFont"
      :value="value"
      :cache-key="`${cacheKey}-${mathFont}`"
      :parser-options="parserOptions"
      tag="div"
    />
    <span
      v-if="streaming"
      class="h-caret bg-accent"
    />
  </div>
</template>
