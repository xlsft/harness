<script setup lang="ts">
import { errorText } from '~/lib/error'
// Inline Best-of-N comparison. Creation belongs to /bestof; this page only reads a group and keeps or discards attempts.
import type { AttemptGroupView, AttemptView } from '~/lib/hosts/types'
import { attemptCheckText, attemptStateText } from '~/lib/hosts/types'

const view = useAttemptsView()
const store = useSessionStore()
const hostStore = useHostsStore()
const route = useRoute()
const toast = useToast()
const error = ref('')
const group = ref<AttemptGroupView | null>(null)
const confirmDiscard = ref(false)
const ATTEMPT_POLL_MS = 3000
let active: symbol | undefined
let opening: AbortController | undefined

// A mutation supersedes any outstanding poll. Only its owner can release the next poll.
async function updateGroup(
  request: (id: string) => Promise<AttemptGroupView>,
  accepted?: (result: AttemptGroupView) => Promise<void> | void
) {
  if (!view.value) return
  const token = Symbol()
  active = token
  try {
    const result = await request(view.value)
    if (token !== active) return
    group.value = result
    await accepted?.(result)
    if (token === active) error.value = ''
  } catch (cause) {
    if (token === active) error.value = errorText(cause)
  } finally {
    if (token === active) active = undefined
  }
}

function loadGroup() {
  if (active) return
  void updateGroup(hostStore.getGroup, async (result) => {
    if (result.attempts.some(a => a.sessionId && store.isSessionMissing(a.sessionId))) await store.refreshList()
  })
}

if (typeof route.query.group === 'string') view.value = route.query.group
watch(() => route.query.group, (id) => {
  if (typeof id === 'string') view.value = id
})
watch(view, (id, _, onCleanup) => {
  error.value = ''
  confirmDiscard.value = false
  group.value = null
  if (!id) return
  loadGroup()
  const timer = setInterval(loadGroup, ATTEMPT_POLL_MS)
  onCleanup(() => {
    active = undefined
    opening?.abort()
    opening = undefined
    clearInterval(timer)
  })
}, { immediate: true, flush: 'sync' })

const shown = computed(() => (group.value?.attempts ?? []).filter(a => a.state !== 'discarded'))
const going = computed(() => (group.value?.attempts ?? []).filter(a => !a.kept && a.state !== 'discarded'))
function keep(a: AttemptView) {
  error.value = ''
  return updateGroup(id => hostStore.keepAttempt(id, a.index))
}

function discard() {
  if (!confirmDiscard.value) {
    confirmDiscard.value = true
    return
  }
  error.value = ''
  return updateGroup(hostStore.discardAttempts, () => {
    confirmDiscard.value = false
    toast.add({ title: tt('The other attempts are being removed') })
  })
}

async function openSession(id: string) {
  opening?.abort()
  opening = new AbortController()
  const { signal } = opening
  const current = await store.openLinked(id, 'work', signal)
  if (!current || signal.aborted) return
  view.value = ''
  await navigateTo('/')
}
</script>

<template>
  <main class="flex h-full min-h-0 flex-col overflow-y-auto p-4 md:p-6">
    <header class="mb-4 flex items-center gap-3">
      <div class="min-w-0 flex-1">
        <h1 class="text-lg font-semibold text-strong">
          {{ tt('Compare attempts') }}
        </h1>
        <p class="truncate text-[12px] text-muted">
          {{ group?.prompt }}
        </p>
      </div>
      <UiButton to="/">
        {{ tt('Back') }}
      </UiButton>
    </header>
    <p
      v-if="error"
      role="alert"
      class="m-0 mb-3 border border-bad px-3 py-2 text-[12px] text-bad"
    >
      {{ error }}
    </p>
    <p
      v-if="!view"
      class="m-0 text-muted"
    >
      {{ tt('No attempt group selected. Start one with /bestof in a session.') }}
    </p>
    <div
      v-else-if="group"
      class="flex min-h-0 flex-1 gap-2 overflow-x-auto"
      data-attempts-compare
    >
      <section
        v-for="a in shown"
        :key="a.index"
        class="flex min-w-[320px] flex-1 flex-col border"
        :class="a.kept ? 'border-accent' : 'border-line'"
        :aria-label="tt('Attempt {0}', [a.index + 1])"
      >
        <header class="flex flex-col gap-1 border-b border-line px-3 py-2 text-[12px]">
          <div class="flex items-center gap-2">
            <span class="text-strong">{{ tt('Attempt {0}', [a.index + 1]) }}</span>
            <span
              v-if="a.kept"
              class="text-accent"
            >{{ tt('Kept') }}</span>
            <span class="ml-auto text-muted">{{ attemptStateText(a) }}</span>
          </div>
          <span
            v-if="a.branch"
            class="truncate font-mono text-[11.5px] text-muted"
          >{{ a.branch }}</span>
          <details
            v-if="a.check"
            class="text-[11.5px]"
          >
            <summary :class="a.check.exitCode === 0 && !a.check.refused ? 'text-ok' : 'text-bad'">
              {{ attemptCheckText(a.check) }}
            </summary>
            <pre class="m-0 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-toned">{{ a.check.output }}</pre>
          </details>
          <div class="flex gap-2">
            <UiButton
              v-if="a.sessionId"
              @click="openSession(a.sessionId)"
            >
              {{ tt('Open') }}
            </UiButton>
            <UiButton
              v-if="!a.kept && a.state !== 'discarding'"
              @click="keep(a)"
            >
              {{ tt('Keep this one') }}
            </UiButton>
          </div>
        </header>
        <div class="min-h-0 flex-1 overflow-auto">
          <DiffPane
            v-if="a.sessionId && store.sessions[a.sessionId]"
            :session="store.sessions[a.sessionId]!"
          />
          <p
            v-else
            class="m-0 px-3 py-2 text-[12px] text-muted"
          >
            {{ tt('No changes to show yet') }}
          </p>
        </div>
      </section>
    </div>
    <p
      v-else-if="view"
      class="m-0 flex items-center gap-2 text-[12px] text-muted"
    >
      <UiLoader variant="inline" /> {{ tt('Loading the attempts') }}
    </p>
    <footer
      v-if="group"
      class="mt-4 flex items-center justify-end gap-2 border-t border-default pt-4"
    >
      <span
        v-if="confirmDiscard"
        class="mr-auto truncate text-[12px] text-bad"
      >
        {{ tt('Removes {0} attempts, their checkouts and the branches {1}', [going.length, going.map(a => a.branch).filter(Boolean).join(', ')]) }}
      </span>
      <UiButton
        v-if="group.keptIndex >= 0 && going.length"
        size="md"
        :tone="confirmDiscard ? 'danger' : 'muted'"
        @click="discard"
      >
        {{ confirmDiscard ? tt('Discard them for good') : tt('Discard the others…') }}
      </UiButton>
      <UiButton
        size="md"
        tone="muted"
        to="/"
      >
        {{ tt('Close') }}
      </UiButton>
    </footer>
  </main>
</template>
