<script setup lang="ts">
const { tt } = useLanguage()

const command = `docker run -d --name harness -p 3000:3000 \\
  -v harness-data:/data \\
  -e HARNESS_PUBLIC_URL=http://localhost:3000 \\
  -e HARNESS_ADMIN_EMAIL=you@example.com \\
  -e HARNESS_ADMIN_PASSWORD="\${HARNESS_ADMIN_PASSWORD:?Set an admin password}" \\
  -e HARNESS_SECRET="$(openssl rand -base64 48)" \\
  --stop-timeout 20 ghcr.io/xlsft/harness:latest`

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
  <section id="install" class="grid lg:grid-cols-2">
    <div class="gutter py-12 lg:py-16">
      <h2 class="text-3xl font-medium tracking-tighter xl:text-5xl">{{ tt('Host your server.') }}</h2>
      <p class="mt-5 max-w-xl text-base wrap-anywhere text-mutedcopy">
        {{ tt('Set HARNESS_ADMIN_PASSWORD in your shell and replace the example email. Start Docker, run the command, then sign in from the macOS app.') }}
      </p>
      <a class="nav mt-5 inline-block font-medium underline underline-offset-4" href="https://github.com/xlsft/harness/blob/main/deploy/README.md">
        {{ tt('Deployment guide') }}
      </a>
    </div>
    <div class="gutter min-w-0 border-t border-line py-12 lg:border-t-0 lg:border-l lg:py-16">
      <div class="mb-4 flex items-center justify-between">
        <UIcon name="i-simple-icons-docker" class="size-7" />
        <UButton color="neutral" variant="ghost" icon="i-lucide-copy" :loading="state.status === 'copying'" @click="copy">
          {{ state.status === 'copied' ? tt('Copied') : tt('Copy command') }}
        </UButton>
      </div>
      <p v-if="state.status === 'error'" role="alert">{{ tt('Select and copy the command manually.') }}</p>
      <pre class="whitespace-pre-wrap wrap-anywhere text-sm leading-6" tabindex="0"><code>{{ command }}</code></pre>
    </div>
  </section>
</template>
