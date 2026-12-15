<script setup lang="ts">
// Desktop sign-in: the server URL, then the device-flow code. The shell opens the verification page in the
// browser; this screen shows the code to confirm and waits. The last server is remembered, unless the machine's
// administrator set one (serverUrl, deploy/mdm): then that one is the only choice.
import { cancelLogin, login, machineConfig, openExternal, type LoginEvent } from '~~/modules/platform/desktop'
import { LAST_SERVER, takeAutoSignIn } from '~/lib/account/recent'

const props = defineProps<{ error?: string }>()
const emit = defineEmits<{ signedIn: [] }>()

const LINKS = [
  { label: 'harness.xlsft.com', url: 'https://harness.xlsft.com' },
  { label: 'GitHub', url: 'https://github.com/xlsft/harness' },
  { label: tt('Self-host the server'), url: 'https://github.com/xlsft/harness/tree/main/deploy' }
]
const server = ref('')
const managed = ref(false)
const code = ref<{ uri: string, code: string } | null>(null)
const busy = ref(false)
const error = ref(props.error ?? '')
// A failure after the code screen (the sidecar did not come up, say) arrives as a prop: show it and
// drop any spinner it interrupted.
watch(() => props.error, (v) => {
  if (!v) return
  error.value = v
  busy.value = false
  code.value = null
})
let stop: (() => void) | undefined

onMounted(async () => {
  try {
    server.value = localStorage.getItem(LAST_SERVER) || 'http://localhost:3737'
  } catch {
    server.value = 'http://localhost:3737'
  }
  try {
    const machine = await machineConfig()
    if (machine.serverUrl) {
      server.value = machine.serverUrl
      managed.value = true
    }
  } catch {
    // An older shell, or none: the user picks.
  }
  // Choosing another account in the account menu signed out to come here: go on with the chosen server.
  if (takeAutoSignIn()) void start()
})
onBeforeUnmount(() => stop?.())

async function start() {
  const url = server.value.trim().replace(/\/+$/, '')
  if (!url || busy.value) return
  busy.value = true
  error.value = ''
  code.value = null
  try {
    localStorage.setItem(LAST_SERVER, url)
  } catch {
    // Not remembered.
  }
  try {
    stop?.()
    stop = await login(url, (e: LoginEvent) => {
      if (e.event === 'code') code.value = { uri: e.verification_uri, code: e.user_code }
      else if (e.event === 'error') {
        error.value = e.message
        busy.value = false
        code.value = null
      } else if (e.event === 'signed_in') {
        busy.value = false
        emit('signedIn')
      }
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
    busy.value = false
  }
}

async function cancel() {
  await cancelLogin()
  stop?.()
  busy.value = false
  code.value = null
}
</script>

<template>
  <div class="flex h-svh flex-col bg-default px-5">
    <div class="flex flex-1 items-center justify-center">
      <div class="flex w-full max-w-[420px] flex-col gap-6">
        <div class="flex flex-col gap-4">
          <UiWordmark class="h-[22px] w-auto self-start text-strong" />
          <div class="flex flex-col gap-1.5">
            <h1 class="m-0 text-[17px] font-semibold text-strong">
              {{ tt('Your workflow, unbounded.') }}
            </h1>
            <p class="m-0 text-[13px] leading-[1.6] text-toned">
              {{ tt('The coding agent you already know, with any model and a server you own.') }}
            </p>
          </div>
        </div>

        <form
          v-if="!code"
          class="flex flex-col gap-3"
          @submit.prevent="start"
        >
          <label class="flex flex-col gap-1.5 text-[12px] text-muted">
            {{ tt('Server') }}
            <input
              v-model="server"
              type="url"
              spellcheck="false"
              autocomplete="url"
              :readonly="managed"
              :aria-label="tt('Server URL')"
              placeholder="https://harness.example.com"
              class="h-9 border border-accented bg-surface px-2.5 text-[12.5px] text-strong outline-none placeholder:text-dimmed focus:border-accent read-only:text-toned"
            >
            <span
              v-if="managed"
              class="text-[11.5px] text-muted"
            >{{ tt('Set by your administrator') }}</span>
          </label>
          <button
            type="submit"
            :disabled="busy || !server.trim()"
            class="h-9 bg-accent text-[12.5px] text-on-accent disabled:opacity-50"
          >
            {{ busy ? tt('Connecting…') : tt('Sign in') }}
          </button>
        </form>

        <div
          v-else
          class="flex flex-col gap-3 border border-accented bg-surface p-4"
        >
          <span class="text-[12px] text-muted">{{ tt('Confirm this code in your browser') }}</span>
          <span class="text-center text-[24px] tracking-[0.2em] text-strong">{{ code.code }}</span>
          <span class="inline-flex items-center gap-2 text-[12px] text-muted">
            <UiIcon
              name="loading"
              :size="13"
              spin
              class="text-accent"
            />{{ tt('Waiting…') }}
          </span>
          <div class="flex gap-2">
            <button
              type="button"
              class="h-8 flex-1 border border-default text-[12px] text-toned hover:text-strong"
              @click="openExternal(code.uri)"
            >
              {{ tt('Open the page again') }}
            </button>
            <button
              type="button"
              class="h-8 flex-1 border border-default text-[12px] text-toned hover:text-strong"
              @click="cancel"
            >
              {{ tt('Cancel') }}
            </button>
          </div>
        </div>

        <p
          v-if="error"
          class="m-0 border border-bad px-2.5 py-1.5 text-[12px] text-bad"
        >
          {{ error }}
        </p>
      </div>
    </div>

    <footer class="flex items-center justify-center gap-4 py-4 text-[11.5px] text-muted">
      <button
        v-for="l in LINKS"
        :key="l.url"
        type="button"
        class="inline-flex items-center gap-1 hover:text-strong"
        @click="openExternal(l.url)"
      >
        {{ l.label }}<UiIcon
          name="arrow-up-right"
          :size="11"
        />
      </button>
    </footer>
  </div>
</template>
