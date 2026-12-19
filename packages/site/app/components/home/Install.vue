<script setup lang="ts">
const { tt } = useLanguage()
const command = 'docker run -d --name harness -p 127.0.0.1:3000:3000 -v harness-data:/data --stop-timeout 20 ghcr.io/xlsft/harness:latest'

const servers = [
  { id: 'local', label: () => tt('Local Docker'), icon: 'i-simple-icons-docker' },
  { id: 'team', label: () => tt('Team server'), icon: 'i-lucide-users' }
] as const
const state = ref<{ server: typeof servers[number]['id'], address?: string, status?: 'copying' | 'copied' | 'error' }>({ server: 'local' })

const address = computed(() => {
  if (state.value.server === 'local') return 'http://localhost:3000'
  if (!state.value.address || !URL.canParse(state.value.address)) return undefined
  const url = new URL(state.value.address)
  return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined
})

const clients = computed(() => [
  { label: tt('Open in browser'), icon: 'i-lucide-globe', href: address.value, hint: address.value || tt('Enter server URL') },
  { label: tt('Desktop app'), icon: 'i-simple-icons-apple', href: 'https://github.com/xlsft/harness/releases/latest', hint: tt('macOS · Beta') },
  { label: tt('Install the CLI'), icon: 'i-lucide-terminal', href: 'https://github.com/xlsft/harness/blob/main/docs/release.md#installing', hint: tt('Installation guide') }
])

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
        <h3 class="gutter flex items-center gap-4 py-6 text-xl tracking-tight">
          <span class="text-blue-400">01</span>{{ tt('Choose a Harness server') }}
        </h3>
        <div class="grid grid-cols-2 divide-x divide-zinc-700 border-y border-zinc-700">
          <button
            v-for="server in servers"
            :key="server.id"
            type="button"
            :aria-pressed="state.server === server.id"
            :aria-controls="`setup-${server.id}`"
            class="flex items-center justify-center gap-3 px-3 py-5 text-sm hover:bg-zinc-800 aria-pressed:bg-azure sm:text-base"
            @click="state.server = server.id"
          >
            <UIcon :name="server.icon" class="size-6 shrink-0" />
            {{ server.label() }}
          </button>
        </div>
        <div class="gutter grid flex-1 py-7">
          <div id="setup-local" :inert="state.server !== 'local'" class="col-start-1 row-start-1 flex min-w-0 flex-col justify-center gap-5 inert:invisible">
            <code class="text-sm leading-6 wrap-anywhere text-blue-300 select-all">{{ command }}</code>
            <UButton class="cta self-start bg-white text-ink hover:bg-zinc-200" :icon="state.status === 'copied' ? 'i-lucide-check' : 'i-lucide-copy'" :loading="state.status === 'copying'" @click="copy">
              {{ state.status === 'copied' ? tt('Copied') : tt('Copy command') }}
            </UButton>
            <p v-if="state.status === 'error'" role="alert">{{ tt('Select and copy the command manually.') }}</p>
          </div>
          <div id="setup-team" :inert="state.server !== 'team'" class="col-start-1 row-start-1 flex min-w-0 flex-col justify-center gap-4 inert:invisible">
            <label for="team-url">{{ tt('Use the server address from your team.') }}</label>
            <input id="team-url" v-model.trim="state.address" type="url" autocomplete="off" placeholder="https://harness.example.com" class="w-full bg-zinc-800 p-4 text-white placeholder:text-zinc-400" :aria-invalid="!!state.address && !address">
            <p v-if="state.address && !address" role="alert" class="text-sm text-blue-300">{{ tt('Enter an HTTPS address without credentials.') }}</p>
          </div>
        </div>
      </div>
      <div class="flex min-w-0 flex-col bg-ink">
        <h3 class="gutter flex items-center gap-4 py-6 text-xl tracking-tight">
          <span class="text-blue-400">02</span>{{ tt('Sign in to Harness') }}
        </h3>
        <a
          v-for="client in clients"
          :key="client.icon"
          :href="client.href"
          :aria-disabled="!client.href"
          target="_blank"
          rel="noreferrer"
          class="gutter flex flex-1 items-center gap-5 border-t border-zinc-700 py-5 transition-colors hover:bg-zinc-800 aria-disabled:bg-ink aria-disabled:text-zinc-400"
        >
          <UIcon :name="client.icon" class="size-8 shrink-0" />
          <span class="min-w-0 flex-1">
            <span class="block text-lg">{{ client.label }}</span>
            <span class="block truncate text-sm text-zinc-400">{{ client.hint }}</span>
          </span>
          <UIcon v-if="client.href" name="i-lucide-arrow-up-right" class="size-6 shrink-0 text-blue-400" />
        </a>
      </div>
    </div>
  </section>
</template>
