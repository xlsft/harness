<script setup lang="ts">
const { tt } = useLanguage()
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
  <section id="install" class="bg-ink text-white">
    <h2 class="gutter section-title border-b border-zinc-700 py-9">{{ tt('Get started') }}</h2>
    <div class="grid gap-px bg-zinc-700 lg:grid-cols-2">
      <div class="flex min-w-0 flex-col bg-ink">
        <h3 class="gutter flex items-center gap-3 border-b border-zinc-700 py-6 text-xl tracking-tight">
          <span class="text-blue-400">01</span>{{ tt('Run Harness with Docker') }}
          <UIcon name="i-simple-icons-docker" class="ml-auto size-8 shrink-0 text-blue-400" />
        </h3>
        <div class="gutter flex flex-1 flex-col justify-center gap-5 py-7">
          <code class="text-sm leading-6 wrap-anywhere text-blue-300 select-all">{{ command }}</code>
          <div class="flex flex-wrap items-center gap-3">
            <UButton class="cta bg-white text-ink hover:bg-zinc-200" :icon="state.status === 'copied' ? 'i-lucide-check' : 'i-lucide-copy'" :loading="state.status === 'copying'" @click="copy">
              {{ state.status === 'copied' ? tt('Copied') : tt('Copy command') }}
            </UButton>
            <UButton
              to="https://github.com/xlsft/harness/blob/main/deploy/README.md#run"
              target="_blank"
              trailing-icon="i-lucide-arrow-up-right"
              class="cta bg-zinc-800 text-white hover:bg-zinc-700"
            >
              {{ tt('Learn more') }}
            </UButton>
          </div>
          <p v-if="state.status === 'error'" role="alert">{{ tt('Select and copy the command manually.') }}</p>
        </div>
      </div>
      <div class="flex min-w-0 flex-col bg-ink">
        <h3 class="gutter flex min-h-20 items-center gap-3 py-6 text-xl tracking-tight">
          <span class="text-blue-400">02</span>{{ tt('Sign in to Harness') }}
        </h3>
        <a
          v-for="client in [
            { label: tt('Open locally'), icon: 'i-lucide-globe', href: 'http://localhost:3000', hint: 'localhost:3000' },
            { label: tt('Desktop app'), icon: 'i-simple-icons-apple', href: 'https://github.com/xlsft/harness/releases/latest', hint: tt('macOS · Beta') }
          ]"
          :key="client.icon"
          :href="client.href"
          target="_blank"
          rel="noreferrer"
          class="gutter flex flex-1 items-center gap-5 border-t border-zinc-700 py-5 transition-colors hover:bg-zinc-800"
        >
          <UIcon :name="client.icon" class="size-8 shrink-0" />
          <span class="flex-1">
            <span class="block text-lg">{{ client.label }}</span>
            <span class="block text-sm text-zinc-400">{{ client.hint }}</span>
          </span>
          <UIcon name="i-lucide-arrow-up-right" class="size-6 shrink-0 text-blue-400" />
        </a>
      </div>
    </div>
  </section>
</template>
