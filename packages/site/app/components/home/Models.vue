<script setup lang="ts">
import { useModelStore } from '~/stores/model.store'

const { tt } = useLanguage()
const model = useModelStore()
const connections = {
  API: {
    label: () => tt('API keys'),
    text: () => tt('Connect Claude, Gemini, DeepSeek or your own OpenAI-compatible endpoint.')
  },
  ChatGPT: {
    label: () => tt('Subscriptions'),
    text: () => tt('Sign in with ChatGPT or connect a plan you already pay for, like Kimi Code or GLM Coding Plan.')
  },
  Ollama: {
    label: () => tt('Local inference'),
    text: () => tt('Run models with Ollama on your own machine or connect an inference server inside your network.')
  },
  ACP: {
    label: () => tt('CLI agents via ACP'),
    text: () => tt('Connect a CLI agent like GitHub Copilot through ACP. It keeps its own tools and sign-in.')
  }
}
</script>

<template>
  <section id="models">
    <div class="gutter grid items-center gap-4 py-10 lg:grid-cols-2">
      <h2 class="section-title">{{ tt('Any model. Same workspace.') }}</h2>
      <p class="max-w-2xl leading-relaxed text-mutedcopy">
        {{ tt('Harness provides the tools and infrastructure. You choose where inference runs and how you pay for it.') }}
      </p>
    </div>
    <div class="grid grid-cols-2 border-y border-line lg:grid-cols-4">
      <button
        v-for="(item, index) in model.models"
        :key="item.name"
        type="button"
        :aria-pressed="model.state.index === index"
        :aria-controls="`connection-${item.label}`"
        class="flex items-center justify-center gap-3 border-line px-3 py-6 text-left text-sm hover:bg-blue-50 active:bg-blue-100 aria-pressed:bg-azure aria-pressed:text-white max-lg:odd:border-r max-lg:nth-1:border-b max-lg:nth-2:border-b sm:text-base lg:not-last:border-r"
        @click="model.select(index)"
      >
        <UIcon :name="item.icon" class="size-5 shrink-0" />
        {{ connections[item.label].label() }}
      </button>
    </div>
    <p aria-live="polite" class="gutter grid min-h-28 items-center py-6 text-center text-balance">
      <span
        v-for="item in model.models"
        :id="`connection-${item.label}`"
        :key="item.label"
        :inert="item.label !== model.active.label"
        class="col-start-1 row-start-1 inert:invisible"
      >
        {{ connections[item.label].text() }}
      </span>
    </p>
  </section>
</template>
