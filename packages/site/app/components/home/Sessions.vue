<script setup lang="ts">
import { useModelStore } from '~/stores/model.store'

const { tt } = useLanguage()
const model = useModelStore()
const state = ref<{ history: string[] }>({ history: [] })
</script>

<template>
  <section id="session" class="grid bg-ink text-white lg:grid-cols-2">
    <div class="gutter py-12 lg:py-16">
      <h2 class="text-3xl font-medium tracking-tighter text-balance xl:text-5xl">
        {{ tt('Switch models. Keep the session.') }}
      </h2>
      <p class="mt-5 max-w-xl text-base text-zinc-400">
        {{ tt('Try a sample task. Choose a model for each step and watch the work pass from one to the next.') }}
      </p>
      <div class="mt-8 flex flex-wrap gap-2">
        <button
          v-for="(item, index) in model.models"
          :key="item.name"
          type="button"
          :aria-pressed="model.state.index === index"
          class="flex items-center gap-2 border border-zinc-700 px-3 py-3 text-sm hover:border-white active:scale-95 aria-pressed:border-white aria-pressed:bg-white aria-pressed:text-ink"
          @click="model.select(index)"
        >
          <UIcon :name="item.icon" class="size-4" />
          {{ item.name }}
        </button>
      </div>
    </div>
    <div class="flex min-w-0 flex-col justify-center border-t border-zinc-700 py-12 lg:border-t-0 lg:border-l lg:py-16">
      <div class="gutter flex items-center gap-3 text-lg font-medium">
        <UIcon name="i-lucide-git-branch" class="size-5 text-zinc-400" />
        {{ tt('Add pagination to search') }}
      </div>
      <ol class="my-6 divide-y divide-zinc-800 border-y border-zinc-800" aria-live="polite">
        <li
          v-for="(step, index) in [tt('Inspect the search API'), tt('Implement cursor pagination'), tt('Test the last page')]"
          :key="index"
          class="gutter flex items-center gap-3 py-4 text-sm sm:text-base"
          :class="index > state.history.length ? 'text-zinc-400' : 'text-white'"
        >
          <UIcon v-if="state.history[index]" name="i-lucide-check" class="size-5 shrink-0 text-green-400" />
          <UIcon v-else name="i-lucide-circle" class="size-4 shrink-0" />
          {{ step }}
          <span v-if="index <= state.history.length" class="ml-auto font-mono text-sm text-blue-300">
            {{ state.history[index] ?? model.active.name }}
          </span>
        </li>
      </ol>
      <div class="gutter">
        <UButton
          v-if="state.history.length < 3"
          class="cta w-fit bg-azure text-white hover:bg-blue-700"
          icon="i-lucide-play"
          @click="state.history.push(model.active.name)"
        >
          {{ tt('Run step with') }} {{ model.active.name }}
        </UButton>
        <UButton v-else class="cta w-fit bg-white text-ink hover:bg-zinc-200" icon="i-lucide-rotate-ccw" @click="state.history = []">
          {{ tt('Restart demo') }}
        </UButton>
      </div>
    </div>
  </section>
</template>
