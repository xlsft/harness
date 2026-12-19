<script setup lang="ts">
const { tt } = useLanguage()
const ask = useTemplateRef<HTMLButtonElement>('ask')
const editor = useTemplateRef<HTMLTextAreaElement>('editor')
const question = ref<string>()
const state = ref<{ p95?: boolean, editing?: boolean, status?: 'copying' | 'copied' | 'error' }>({})

const methods = {
  async open() {
    question.value ??= tt('How did we measure this improvement?')
    state.value.editing = true
    await nextTick()
    editor.value?.select()
  },
  async close() {
    state.value.editing = undefined
    state.value.status = undefined
    await nextTick()
    ask.value?.focus()
  },
  async copy() {
    if (!question.value?.trim() || state.value.status === 'copying') return
    state.value.status = 'copying'
    try {
      await navigator.clipboard.writeText(draft.value)
      state.value.status = 'copied'
    } catch {
      state.value.status = 'error'
    }
  }
}

const selection = computed<string>(() => state.value.p95
  ? tt('p95 fell from 840 to 420 ms')
  : tt('median latency fell from 320 to 120 ms'))
const draft = computed<string>(() => `checkout.html · WEB-42\n> ${selection.value}\n\n${question.value?.trim() ?? ''}`)
</script>

<template>
  <article class="flex min-w-0 flex-1 flex-col bg-white text-ink" @keydown.esc="methods.close">
    <div class="flex items-center gap-3 border-b border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300 sm:gap-5 sm:px-5" aria-hidden="true">
      <div class="flex gap-1.5">
        <span v-for="index in 3" :key="index" class="size-2.5 bg-zinc-500" />
      </div>
      <div class="hidden items-center gap-3 sm:flex">
        <UIcon name="i-lucide-chevron-left" />
        <UIcon name="i-lucide-chevron-right" />
      </div>
      <div class="flex min-w-0 flex-1 items-center justify-center gap-2 bg-ink px-2 py-1.5">
        <UIcon name="i-lucide-globe" class="shrink-0 text-zinc-400" />
        <span class="truncate">artifacts / checkout.html</span>
      </div>
      <UIcon name="i-lucide-ellipsis" class="size-5 shrink-0" />
    </div>
    <div class="min-h-72 flex-1 basis-0 overflow-y-auto px-4 py-3 text-sm sm:min-h-54 sm:px-6">
      <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span v-if="!state.editing" class="text-mutedcopy">{{ tt('Performance report') }} · v2</span>
        <button v-if="state.editing" type="button" class="nav flex items-center gap-2" @click="methods.close">
          <UIcon name="i-lucide-x" /> {{ tt('Back to report') }}
        </button>
        <button v-else type="button" class="nav flex items-center gap-2" @click="state.p95 = state.p95 ? undefined : true">
          <UIcon name="i-lucide-refresh-cw" />
          {{ state.p95 ? tt('Show median') : tt('Show p95') }}
        </button>
      </div>
      <template v-if="!state.editing">
        <h3 class="text-2xl font-medium tracking-tight">{{ tt('Checkout latency') }}</h3>
        <p class="mt-4 leading-6">
          {{ tt('After removing the duplicate request,') }}
          <span class="relative mt-10 inline-block max-w-full align-baseline">
            <button
              ref="ask"
              type="button"
              class="absolute bottom-full left-0 flex items-center gap-2 bg-azure px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white hover:bg-blue-700 active:bg-blue-800"
              @click="methods.open"
            >
              <img src="/logo.svg" alt="" class="w-5 brightness-0 invert">
              {{ tt('Ask Agent') }}
            </button>
            <mark class="border-l-2 border-azure bg-blue-200 px-1 py-0.5 text-ink box-decoration-clone">{{ selection }}</mark>.
          </span>
        </p>
        <p class="mt-4 leading-6">{{ tt('We traced the delay to a second inventory check at checkout.') }}</p>
        <p class="mt-4 leading-6 text-mutedcopy">{{ tt('The next release should include a regression test for slow mobile connections.') }}</p>
      </template>
      <div v-else class="space-y-2">
        <blockquote class="border-l-2 border-azure bg-blue-100 px-3 py-2">{{ selection }}</blockquote>
        <label for="artifact-question" class="sr-only">{{ tt('Question about this selection') }}</label>
        <textarea
          id="artifact-question"
          ref="editor"
          v-model="question"
          class="block w-full resize-y border border-line p-1.5"
          rows="2"
          @input="state.status = undefined"
        />
        <div class="flex flex-wrap items-center gap-3">
          <UButton class="rounded-none bg-azure text-white hover:bg-blue-700" icon="i-lucide-copy" :disabled="!question?.trim()" :loading="state.status === 'copying'" @click="methods.copy">
            {{ state.status === 'copied' ? tt('Copied') : tt('Copy prompt') }}
          </UButton>
          <span class="text-xs text-mutedcopy">{{ tt('Copy the draft to use it with your agent.') }}</span>
        </div>
        <template v-if="state.status === 'error'">
          <p role="alert">{{ tt('Select and copy the draft manually.') }}</p>
          <pre class="whitespace-pre-wrap wrap-anywhere text-sm">{{ draft }}</pre>
        </template>
      </div>
    </div>
  </article>
</template>
