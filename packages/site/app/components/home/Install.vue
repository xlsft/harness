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
  <section id="install" class="gutter bg-ink py-12 text-white">
    <h2 class="section-title">{{ tt('Start your workspace.') }}</h2>
    <p class="mt-5 text-zinc-300">
      {{ tt('Run a Harness server locally with Docker, or connect to your team’s server.') }}
    </p>
    <div class="my-7 flex flex-wrap items-center justify-between gap-5">
      <code class="min-w-0 flex-1 basis-2xl wrap-anywhere text-sm leading-6 text-blue-300">{{ command }}</code>
      <UButton class="cta bg-white text-ink hover:bg-zinc-200" :icon="state.status === 'copied' ? 'i-lucide-check' : 'i-lucide-copy'" :loading="state.status === 'copying'" @click="copy">
        {{ state.status === 'copied' ? tt('Copied') : tt('Copy command') }}
      </UButton>
    </div>
    <p v-if="state.status === 'error'" role="alert">{{ tt('Select and copy the command manually.') }}</p>
    <p class="text-zinc-300">
      {{ tt('Sign in at your server address. For a local setup, open') }}
      <code class="text-white">http://localhost:3000</code>
    </p>
    <div class="mt-5 flex flex-wrap items-center gap-x-8 gap-y-3 text-sm">
      <a class="nav flex items-center gap-2 underline underline-offset-4" href="https://github.com/xlsft/harness/releases/latest">
        <UIcon name="i-simple-icons-apple" />{{ tt('Desktop beta · macOS') }}
      </a>
      <a class="nav flex items-center gap-2 underline underline-offset-4" href="https://github.com/xlsft/harness/blob/main/docs/release.md#installing">
        <UIcon name="i-lucide-terminal" />{{ tt('Install the CLI') }}
      </a>
    </div>
  </section>
</template>
