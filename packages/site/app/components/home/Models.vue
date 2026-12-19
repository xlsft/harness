<script setup lang="ts">
const { tt } = useLanguage()
const examples = [
  { name: 'Claude', icon: 'i-simple-icons-anthropic' },
  { name: 'OpenAI', icon: 'i-simple-icons-openai' },
  { name: 'Gemini', icon: 'i-simple-icons-googlegemini' },
  { name: 'DeepSeek', icon: 'i-simple-icons-deepseek' },
  { name: 'Ollama', icon: 'i-simple-icons-ollama' },
  { name: 'Kimi', icon: 'i-simple-icons-kimi' },
  { name: 'OpenRouter', icon: 'i-simple-icons-openrouter' },
  { name: 'GitHub Copilot', icon: 'i-simple-icons-githubcopilot' }
]
const connections = [
  { icon: 'i-lucide-credit-card', label: () => tt('Use a subscription') },
  { icon: 'i-lucide-key-round', label: () => tt('Bring an API key') },
  { icon: 'i-lucide-cpu', label: () => tt('Run models locally') },
  { icon: 'i-lucide-terminal', label: () => tt('Connect an ACP agent') }
]
</script>

<template>
  <section id="models">
    <div class="gutter grid items-center gap-4 py-10 lg:grid-cols-2">
      <h2 class="section-title">{{ tt('Any model. Same workspace.') }}</h2>
      <p class="leading-relaxed text-mutedcopy">
        {{ tt('Everyone on your team can choose their own model and still share the same projects, tools and knowledge base.') }}
      </p>
    </div>
    <div class="grid border-y border-line md:flex">
      <div class="model-stream flex min-w-0 flex-1 items-center overflow-clip">
        <div v-for="copy in 3" :key="copy" :aria-hidden="copy !== 1" class="flex shrink-0 items-center py-8 md:py-10">
          <span v-for="example in examples" :key="example.name" class="flex items-center gap-3 px-6 text-2xl font-medium tracking-tighter whitespace-nowrap lg:px-9 lg:text-3xl">
            <UIcon :name="example.icon" class="size-8 lg:size-10" />
            {{ example.name }}
          </span>
        </div>
      </div>
      <div class="flex items-center gap-4 bg-azure px-5 py-5 text-white md:px-8 xl:px-12">
        <UIcon name="i-lucide-box" class="size-9 shrink-0" />
        <div>
          <h3 class="text-xl font-medium tracking-tight">{{ tt('Or your own model') }}</h3>
          <p class="mt-1 text-sm">{{ tt('On your hardware or in the cloud') }}</p>
        </div>
      </div>
    </div>
    <ul class="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
      <li
        v-for="connection in connections"
        :key="connection.icon"
        class="flex items-center gap-2 bg-white px-3 py-5 text-sm sm:justify-center sm:py-6 lg:gap-3 xl:text-base max-lg:odd:pl-(--site-gutter) max-lg:even:pr-(--site-gutter) lg:first:pl-(--site-gutter) lg:last:pr-(--site-gutter) lg:first:justify-start lg:last:justify-end"
      >
        <UIcon :name="connection.icon" class="size-5 shrink-0 text-azure" />
        {{ connection.label() }}
      </li>
    </ul>
  </section>
</template>
