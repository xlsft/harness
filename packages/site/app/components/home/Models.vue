<script setup lang="ts">
import { useModelStore } from '~/stores/model.store'

const { tt } = useLanguage()
const model = useModelStore()
const connections = {
  API: {
    label: () => tt('API keys'),
    icon: 'i-lucide-key-round',
    detail: () => tt('Gemini, DeepSeek or any OpenAI-compatible endpoint')
  },
  ChatGPT: {
    label: () => tt('Subscriptions'),
    icon: 'i-lucide-credit-card',
    detail: () => tt('Use an existing ChatGPT, Kimi Code or GLM Coding Plan subscription')
  },
  Ollama: {
    label: () => tt('Local inference'),
    icon: 'i-lucide-cpu',
    detail: () => tt('Run models on your machine or a server on your network')
  },
  ACP: {
    label: () => tt('CLI agents via ACP'),
    icon: 'i-lucide-terminal',
    detail: () => tt('Connect agents from the ACP registry with their own tools and sign-in')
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
    <ul class="grid gap-px border-t border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
      <li
        v-for="item in model.models"
        :key="item.name"
        class="flex flex-col gap-4 bg-white px-5 py-7 sm:gap-7 xl:px-10 xl:py-10"
      >
        <h3 class="flex items-center gap-2 self-start text-sm text-azure">
          <UIcon :name="connections[item.label].icon" class="size-5 shrink-0" />
          {{ connections[item.label].label() }}
        </h3>
        <div class="flex items-center gap-3 text-2xl font-medium tracking-tighter xl:text-3xl">
          <UIcon :name="item.icon" class="size-9 shrink-0 xl:size-11" />
          {{ item.name }}
        </div>
        <p class="text-sm leading-6 text-mutedcopy">{{ connections[item.label].detail() }}</p>
      </li>
    </ul>
  </section>
</template>
