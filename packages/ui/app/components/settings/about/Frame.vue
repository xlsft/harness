<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
// Settings > About: the wordmark, the slogan, versions of this app, the client and the server it is
// signed in to, whether newer ones exist, links, author and license.
import { isDesktop, openExternal, openWithDefaultApp } from '~~/modules/platform/desktop'
import { RELEASES_URL, isDevVersion, isNewer, latestReleaseTag, serverUpgradeCommands } from '~/lib/releases'

const usersStore = useUsersStore()
const deviceStore = useDeviceStore()
const store = useSessionStore()
const desktop = isDesktop()
const update = useAppUpdate()
const config = useRuntimeConfig()
const copyText = useCopyText()

// Looked up when this page opens: the server's version compared with the newest release. The server has no part in it.
const latestTag = ref('')
const isAdmin = ref(store.account.role === 'admin')
const COPY_FEEDBACK_MS = 1500
const copied = ref(false)
const diagCopied = ref(false)
for (const feedback of [copied, diagCopied]) {
  watch(feedback, (shown, _, onCleanup) => {
    if (!shown) return
    const timer = setTimeout(() => (feedback.value = false), COPY_FEEDBACK_MS)
    onCleanup(() => clearTimeout(timer))
  })
}

onMounted(async () => {
  void update.check()
  try {
    if (usersStore.connected) isAdmin.value = await usersStore.isAdmin()
  } catch {
    // Keep what the shell said.
  }
  try {
    latestTag.value = await latestReleaseTag()
  } catch {
    // Offline, or no release yet: nothing to compare with, and nothing worth saying.
  }
})
const serverBehind = computed(() => {
  const v = store.serverVersion
  return !!v && !isDevVersion(v) && !!latestTag.value && isNewer(latestTag.value, v)
})
const upgradeCommands = computed(() => serverUpgradeCommands(latestTag.value))
async function copyCommands() {
  copied.value = false
  copied.value = await copyText(upgradeCommands.value)
}

const host = computed(() => {
  try {
    return store.account.server ? new URL(store.account.server).host : ''
  } catch {
    return store.account.server
  }
})

const facts = computed(() => [
  { label: tt('App'), value: `${desktop ? 'Desktop' : 'Web'} ${update.current.value || String(config.public.version)}` },
  { label: tt('Client'), value: store.clientVersion || '—' },
  { label: tt('Server'), value: [host.value || (desktop ? '' : 'this page\'s server'), store.serverVersion].filter(Boolean).join(' · ') || '—' },
  { label: tt('Models'), value: store.models.length ? `${store.models.length} available` : '—' }
])

const LINKS = [
  { label: tt('Website'), detail: 'harness.xlsft.com', url: 'https://harness.xlsft.com', icon: 'globe' },
  { label: tt('Source code'), detail: 'github.com/xlsft/harness', url: 'https://github.com/xlsft/harness', icon: 'code' },
  { label: tt('Self-host the server'), detail: 'deploy guide', url: 'https://github.com/xlsft/harness/tree/main/deploy', icon: 'box' },
  { label: tt('Report an issue'), detail: 'GitHub issues', url: 'https://github.com/xlsft/harness/issues', icon: 'flag' }
] as const

// Troubleshooting: the client writes the report (versions, sync, what each open session's model lacks, the end of its
// log, nothing secret); this page only copies it or opens the folder it names.
const diagError = ref('')
async function copyDiagnostics() {
  diagCopied.value = false
  diagError.value = ''
  try {
    const d = await deviceStore.getDiagnostics()
    diagCopied.value = await copyText(d.text)
  } catch (e) {
    diagError.value = e instanceof Error ? e.message : String(e)
  }
}
async function openLogs() {
  diagError.value = ''
  try {
    const d = await deviceStore.getDiagnostics()
    await openWithDefaultApp(d.logsDir)
  } catch (e) {
    diagError.value = e instanceof Error ? e.message : String(e)
  }
}
</script>

<template>
  <div class="flex flex-col gap-8">
    <div class="relative flex flex-col items-start gap-5 overflow-hidden border border-default bg-surface px-6 py-7">
      <AppMascot
        aria-hidden="true"
        class="absolute right-5 bottom-0 max-sm:hidden"
      />
      <div class="flex items-center gap-2">
        <UiWordmark class="h-[30px] w-auto text-strong" />
        <AppBuild />
      </div>
      <div class="flex flex-col gap-2">
        <h2 class="m-0 text-[17px] font-semibold text-strong">
          {{ tt('Your workflow, unbounded.') }}
        </h2>
        <p class="m-0 max-w-[460px] text-[12.5px] leading-[1.6] text-toned">
          {{ tt('The coding agent you already know, with any model and a server you own.') }}
        </p>
      </div>
    </div>

    <dl class="m-0 grid grid-cols-2 overflow-hidden border border-default max-sm:grid-cols-1">
      <div
        v-for="(f, i) in facts"
        :key="f.label"
        class="flex flex-col gap-1 px-4 py-3"
        :class="[i % 2 ? 'border-l border-default max-sm:border-l-0' : '', i > 1 ? 'border-t border-default' : i === 1 ? 'max-sm:border-t max-sm:border-default' : '']"
      >
        <dt class="text-[11px] text-muted">
          {{ f.label }}
        </dt>
        <dd class="m-0 truncate text-[12.5px] text-strong tabular-nums">
          {{ f.value }}
        </dd>
      </div>
    </dl>

    <div
      v-if="desktop && (update.phase.value !== 'idle' || update.unavailable.value)"
      class="flex flex-col gap-3 border border-default px-4 py-3"
    >
      <p
        v-if="update.phase.value === 'idle'"
        class="m-0 text-[11.5px] text-muted"
      >
        {{ tt('This app can\'t update itself: {0}.', [update.unavailable.value]) }}
      </p>
      <template v-else>
        <div class="flex items-center gap-3">
          <span class="min-w-0 flex-1 truncate text-[12.5px] text-strong">
            {{ tt('{0} · v{1}', [update.phase.value === 'installed' ? tt('Restart to finish updating') : tt('Update available'), update.version.value]) }}
          </span>
          <UiButton
            v-if="update.phase.value === 'installed'"
            @click="update.restart()"
          >
            {{ tt('Restart') }}
          </UiButton>
          <UiButton
            v-else
            :disabled="update.phase.value === 'installing'"
            @click="update.install()"
          >
            {{ update.phase.value === 'installing' ? tt('Downloading…') : tt('Update') }}
          </UiButton>
        </div>
        <p
          v-if="update.error.value"
          class="m-0 text-[11.5px] text-bad"
        >
          {{ update.error.value }}
        </p>
        <div
          v-if="update.notes.value"
          class="max-h-56 overflow-auto"
        >
          <TranscriptMarkdownBlock :text="update.notes.value" />
        </div>
      </template>
    </div>

    <p
      v-if="desktop && update.held.value.version"
      class="m-0 border border-default px-4 py-3 text-[11.5px] text-muted"
    >
      {{ tt('v{0} is available, but your administrator allows versions up to {1}, so this app isn\'t offered it.', [update.held.value.version, update.held.value.max]) }}
    </p>

    <div
      v-if="serverBehind"
      class="flex flex-col gap-3 border border-default px-4 py-3"
    >
      <div class="flex items-center gap-3">
        <span class="min-w-0 flex-1 truncate text-[12.5px] text-strong">
          {{ tt('Server {0} · {1} is available', [store.serverVersion, latestTag]) }}
        </span>
        <button
          type="button"
          class="text-[11.5px] text-muted hover:text-strong"
          @click="openExternal(`${RELEASES_URL}/tag/${latestTag}`)"
        >
          {{ tt('What\'s new') }}
        </button>
      </div>
      <template v-if="isAdmin">
        <p class="m-0 text-[11.5px] text-muted">
          {{ tt('The server doesn\'t update itself. On its host:') }}
        </p>
        <pre class="m-0 overflow-x-auto bg-surface p-3 text-[11.5px] leading-[1.6] text-strong">{{ upgradeCommands }}</pre>
        <div>
          <UiButton @click="copyCommands">
            {{ copied ? tt('Copied') : tt('Copy commands') }}
          </UiButton>
        </div>
      </template>
      <p
        v-else
        class="m-0 text-[11.5px] text-muted"
      >
        {{ tt('Your server\'s admin updates it.') }}
      </p>
    </div>

    <div
      v-if="usersStore.connected"
      class="flex flex-col"
    >
      <h3 class="m-0 mb-2 text-[11px] font-normal text-muted">
        {{ tt('Troubleshooting') }}
      </h3>
      <div class="flex flex-col gap-3 border border-default px-4 py-3">
        <p class="m-0 text-[11.5px] text-muted">
          {{ tt('The client keeps a log on this machine. The diagnostics report has versions, sync and the tools each open session offers its model, without tokens or messages.') }}
        </p>
        <div class="flex flex-wrap gap-2">
          <UiButton @click="copyDiagnostics">
            {{ diagCopied ? tt('Copied') : tt('Copy diagnostics') }}
          </UiButton>
          <UiButton
            v-if="desktop"
            @click="openLogs"
          >
            {{ tt('Open logs folder') }}
          </UiButton>
        </div>
        <p
          v-if="diagError"
          class="m-0 text-[11.5px] text-bad"
        >
          {{ diagError }}
        </p>
      </div>
    </div>

    <SettingsAboutDoctor />

    <div class="flex flex-col">
      <h3 class="m-0 mb-2 text-[11px] font-normal text-muted">
        {{ tt('Links') }}
      </h3>
      <div class="flex flex-col overflow-hidden border border-default">
        <button
          v-for="l in LINKS"
          :key="l.url"
          type="button"
          class="group flex min-h-11 items-center gap-3 border-b border-default px-4 text-left last:border-b-0 hover:bg-hover"
          @click="openExternal(l.url)"
        >
          <UiIcon
            :name="l.icon"
            class="text-muted group-hover:text-strong"
          />
          <span class="text-[12.5px] text-strong">{{ l.label }}</span>
          <span class="min-w-0 flex-1 truncate text-[11.5px] text-muted">{{ l.detail }}</span>
          <UiIcon
            name="arrow-up-right"
            :size="13"
            class="text-muted group-hover:text-strong"
          />
        </button>
      </div>
    </div>

    <p class="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted">
      <span>{{ tt('Made by') }}</span>
      <button
        type="button"
        class="text-strong hover:text-accent"
        @click="openExternal('https://github.com/xlsft')"
      >
        {{ tt('xlsft') }}
      </button>
      <span>·</span>
      <span>{{ tt('MIT License') }}</span>
      <span>·</span>
      <span>© 2026</span>
    </p>
  </div>
</template>
