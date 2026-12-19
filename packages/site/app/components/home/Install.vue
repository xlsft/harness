<script setup lang="ts">
import { useModelStore } from '~/stores/model.store'

const { tt } = useLanguage()
const model = useModelStore()
const guidance = {
  Claude: () => tt('Add Anthropic as a provider and enter your API key to use Claude.'),
  GPT: () => tt('Sign in with ChatGPT under Subscriptions or add your OpenAI API key.'),
  Gemini: () => tt('Connect Gemini with your Google AI API key.'),
  DeepSeek: () => tt('Add DeepSeek as a provider and enter your API key.'),
  Ollama: () => tt('Connect Ollama to use a model installed on your machine.')
}
const command = 'docker run -d --name harness -p 127.0.0.1:3000:3000 -v harness-data:/data --stop-timeout 20 ghcr.io/xlsft/harness:latest'

const state = ref<{ status?: 'copying' | 'copied' | 'error' }>({})

async function copy() {
  state.value.status = 'copying'
  try {
    await navigator.clipboard.writeText(command)
    state.value.status = 'copied'
  } catch {
    state.value.status = 'error'
  }
}
</script>

<template>
  <section id="install" class="border-t border-line">
    <h2 class="gutter py-12 text-3xl font-medium tracking-tighter xl:text-5xl">{{ tt('Get started') }}</h2>
    <div class="grid border-t border-line lg:grid-cols-2">
      <div class="gutter min-w-0 py-10">
        <h3 class="text-2xl font-medium tracking-tight">{{ tt('1. Start with a server') }}</h3>
        <p class="mt-4 max-w-2xl leading-relaxed text-mutedcopy">
          {{ tt('If your team already runs Harness, ask for the server address and go straight to the app.') }}
        </p>
        <p class="mt-5 leading-relaxed">{{ tt('On your own? Start Docker on your Mac and run this command in Terminal.') }}</p>
        <pre class="my-5 whitespace-pre-wrap wrap-anywhere text-sm leading-6" tabindex="0"><code>{{ command }}</code></pre>
        <div class="flex flex-wrap items-center gap-5">
          <UButton class="cta bg-ink text-white hover:bg-zinc-800" :icon="state.status === 'copied' ? 'i-lucide-check' : 'i-lucide-copy'" :loading="state.status === 'copying'" @click="copy">
            {{ state.status === 'copied' ? tt('Copied') : tt('Copy command') }}
          </UButton>
          <a class="nav underline underline-offset-4" href="https://github.com/xlsft/harness/blob/main/deploy/README.md">
            {{ tt('Set up a team server') }}
          </a>
        </div>
        <p v-if="state.status === 'error'" role="alert">{{ tt('Select and copy the command manually.') }}</p>
      </div>
      <div class="gutter border-t border-line py-10 lg:border-t-0 lg:border-l">
        <h3 class="text-2xl font-medium tracking-tight">{{ tt('2. Connect the macOS app') }}</h3>
        <p class="mt-4 max-w-2xl leading-relaxed text-mutedcopy">
          {{ tt('Sign in with your team’s server address. For a new local server, enter') }}
          <code class="text-ink">http://localhost:3000</code>
          {{ tt('and create your account.') }}
        </p>
        <p class="mt-5 leading-relaxed">{{ tt('Choose a model in Settings → Models.') }}</p>
        <div class="my-5 flex flex-wrap gap-2">
          <button
            v-for="(item, index) in model.models"
            :key="item.name"
            type="button"
            :aria-pressed="model.state.index === index"
            class="flex items-center gap-2 border border-line px-3 py-3 text-sm hover:border-azure active:scale-95 aria-pressed:border-azure aria-pressed:bg-azure aria-pressed:text-white"
            @click="model.select(index)"
          >
            <UIcon :name="item.icon" class="size-4" />
            {{ item.name }}
          </button>
        </div>
        <p class="mb-6 max-w-2xl text-mutedcopy" aria-live="polite">
          {{ guidance[model.active.name]() }}
        </p>
        <UButton to="https://github.com/xlsft/harness/releases/latest" icon="i-simple-icons-apple" class="cta bg-ink text-white hover:bg-zinc-800">
          {{ tt('Download for macOS') }}
        </UButton>
      </div>
    </div>
  </section>
</template>
