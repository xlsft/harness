<script setup lang="ts">
import { errorText } from '~/lib/error'
// Settings > About: what `harness-client doctor` says about the machine this client runs on. The client runs the checks
// (AgentService.RunDoctor); opening the page runs the quick ones, and the button also starts the MCP servers.
import type { DoctorCheckVM, DoctorReport, DoctorState } from '~/lib/doctor'

const deviceStore = useDeviceStore()
const report = ref<DoctorReport | null>(null)
const running = ref(false)
const error = ref('')
const withMcp = ref(false)

async function run(mcp: boolean) {
  if (!deviceStore.connected || running.value) return
  running.value = true
  error.value = ''
  try {
    report.value = await deviceStore.runDoctor({ skipMcp: !mcp })
    withMcp.value = mcp
  } catch (e) {
    error.value = errorText(e)
  } finally {
    running.value = false
  }
}

onMounted(() => void run(false))

const TITLES: Record<string, string> = {
  signin: tt('Sign-in'),
  server: tt('Server'),
  version: tt('Version skew'),
  version_policy: tt('Version policy'),
  keychain: tt('Keychain'),
  sandbox: tt('Sandbox'),
  mcp: tt('MCP servers'),
  disk: tt('Disk space'),
  git: tt('git'),
  proxy: tt('Proxy')
}
const STATES: Record<DoctorState, { label: string, cls: string }> = {
  pass: { label: tt('Pass'), cls: 'text-ok' },
  warn: { label: tt('Warn'), cls: 'text-warn' },
  fail: { label: tt('Fail'), cls: 'text-bad' },
  skip: { label: tt('Skip'), cls: 'text-muted' }
}
const title = (c: DoctorCheckVM) => TITLES[c.id] ?? c.title
const problems = computed(() => report.value?.checks.filter(c => c.status === 'warn' || c.status === 'fail').length ?? 0)
</script>

<template>
  <section
    class="flex flex-col"
    :aria-label="tt('Health check')"
  >
    <div class="mb-2 flex items-center gap-3">
      <h3 class="m-0 flex-1 text-[13px] font-semibold text-strong">
        {{ tt('Health check') }}
        <span
          v-if="report && !running"
          class="ml-1"
        >· {{ problems ? tt('{0} to look at', [problems]) : tt('all good') }}</span>
      </h3>
      <UiButton
        size="md"
        :disabled="running || !deviceStore.connected"
        @click="run(true)"
      >
        <UiIcon
          v-if="running"
          name="loading"
          spin
          :size="14"
        />
        {{ withMcp ? tt('Check again') : tt('Also start MCP servers') }}
      </UiButton>
    </div>
    <p class="set-desc mb-3">
      {{ tt('Check this device for connection and setup issues.') }}
    </p>
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
    >
      {{ error }}
    </UiNotice>
    <ul
      v-else-if="report"
      class="set-list m-0 list-none p-0"
    >
      <li
        v-for="c in report.checks"
        :key="c.id"
        class="set-tile flex items-center gap-3 px-4 py-3"
      >
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="text-[13px] font-medium text-strong">{{ title(c) }}</span>
          <span class="text-xs wrap-anywhere text-muted">{{ c.detail }}</span>
          <span
            v-if="c.hint && (c.status === 'warn' || c.status === 'fail')"
            class="font-mono text-xs wrap-anywhere text-toned"
          >{{ c.hint }}</span>
        </div>
        <span
          class="shrink-0 text-xs"
          :class="STATES[c.status].cls"
        >{{ STATES[c.status].label }}</span>
      </li>
    </ul>
    <SettingsLoader
      v-else-if="deviceStore.connected"
      inline
    />
    <p
      v-else
      class="set-tile m-0 px-4 py-3 text-[11.5px] text-muted"
    >
      {{ tt('Connect a client to check its machine.') }}
    </p>
  </section>
</template>
