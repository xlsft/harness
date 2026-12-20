<script setup lang="ts">
const props = defineProps<{ code: string }>()
const { tt } = useLanguage()
const state = ref<{ status?: 'copied' | 'failed' }>({})

async function copy() {
  try {
    await navigator.clipboard.writeText(props.code)
    state.value.status = 'copied'
  } catch {
    state.value.status = 'failed'
  }
}
</script>

<template>
  <div class="relative mt-5 border border-zinc-700 bg-ink text-white">
    <pre class="overflow-auto p-5 pr-16 text-sm leading-6 whitespace-pre-wrap wrap-anywhere"><code class="font-sans">{{ code }}</code></pre>
    <UButton
      class="absolute top-3 right-3 text-white hover:bg-zinc-700"
      variant="ghost"
      :icon="state.status === 'copied' ? 'i-lucide-check' : 'i-lucide-copy'"
      :aria-label="state.status === 'copied' ? tt('Copied') : tt('Copy command')"
      @click="copy"
    />
    <span v-if="state.status === 'failed'" class="block px-5 pb-4 text-sm" role="alert">{{ tt('Select and copy the command manually.') }}</span>
  </div>
</template>
