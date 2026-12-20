<script setup lang="ts">
import { errorText } from '~/lib/error'
import { AttemptState, type AttemptGroup } from '~/gen/harness/agent/v1/agent_pb'
import { attemptCheckText, attemptStateText } from '~/lib/session/attempts'
import { useAttemptsStore } from '~/stores/attempts.store'
import { useConnectionStore } from '~/stores/connection.store'

const store = useSessionStore()
const attempts = useAttemptsStore()
const connection = useConnectionStore()
const route = useRoute()
const view = computed(() => typeof route.query.group === 'string' ? route.query.group : '')
const state = ref<{ error?: string, busy?: boolean, confirmDiscard?: boolean, retry: number }>({ retry: 0 })
const group = shallowRef<AttemptGroup>()
const shown = computed(() => (group.value?.attempts ?? []).filter(a => a.state !== AttemptState.DISCARDED))
const going = computed(() => shown.value.filter(a => !a.kept))
const unfinished = computed(() => shown.value.some(a => [AttemptState.PENDING, AttemptState.RUNNING, AttemptState.DISCARDING].includes(a.state)))
let opening: AbortController | undefined
let active: AbortSignal | undefined

watch([view, () => connection.version, () => state.value.retry], async ([id], _, cleanup) => {
  group.value = undefined
  state.value.error = undefined
  state.value.busy = undefined
  state.value.confirmDiscard = undefined
  if (!id) return
  const controller = new AbortController()
  const { signal } = controller
  active = signal
  cleanup(() => {
    controller.abort()
    opening?.abort()
  })
  try {
    for await (const { group: result } of attempts.watchGroup(id, signal)) {
      if (signal.aborted) return
      if (!result) continue
      if (result.keptIndex !== group.value?.keptIndex) state.value.confirmDiscard = undefined
      group.value = result
      if (result.attempts.some(a => a.sessionId && store.isSessionMissing(a.sessionId))) await store.refreshList()
    }
    if (!signal.aborted) state.value.error = tt('Disconnected')
  } catch (cause) {
    if (!signal.aborted) state.value.error = errorText(cause)
  }
}, { immediate: true, flush: 'sync' })

async function mutate(index?: number) {
  const signal = active
  if (!signal || signal.aborted || state.value.busy || !group.value) return
  state.value.busy = true
  state.value.confirmDiscard = undefined
  state.value.error = undefined
  try {
    if (index === undefined) await attempts.discard(group.value.id, signal)
    else await attempts.keep(group.value.id, index, signal)
  } catch (cause) {
    if (!signal.aborted) state.value.error = errorText(cause)
  } finally {
    if (!signal.aborted) state.value.busy = undefined
  }
}

function discard() {
  if (state.value.confirmDiscard) return mutate()
  state.value.confirmDiscard = true
}

async function openSession(id: string) {
  opening?.abort()
  opening = new AbortController()
  const { signal } = opening
  const current = await store.openLinked(id, 'work', signal)
  if (current && !signal.aborted) await navigateTo('/')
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
      v-if="state.error"
      role="alert"
      class="m-0 mb-3 border border-bad px-3 py-2 text-[12px] text-bad"
    >
      {{ state.error }}
      <UiButton @click="state.retry++">
        {{ tt('Retry') }}
      </UiButton>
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
              v-if="!a.kept && a.state !== AttemptState.DISCARDING && a.sessionId"
              :disabled="state.busy"
              @click="mutate(a.index)"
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
      v-else-if="view && !state.error"
      class="m-0 flex items-center gap-2 text-[12px] text-muted"
    >
      <UiLoader variant="inline" /> {{ tt('Loading the attempts') }}
    </p>
    <footer
      v-if="group"
      class="mt-4 flex items-center justify-end gap-2 border-t border-default pt-4"
    >
      <span
        v-if="state.confirmDiscard"
        class="mr-auto truncate text-[12px] text-bad"
      >
        {{ tt('Removes {0} attempts, their checkouts and the branches {1}', [going.length, going.map(a => a.branch).filter(Boolean).join(', ')]) }}
      </span>
      <UiButton
        v-if="group.keptIndex >= 0 && going.length"
        :disabled="state.busy || unfinished"
        size="md"
        :tone="state.confirmDiscard ? 'danger' : 'muted'"
        @click="discard"
      >
        {{ state.confirmDiscard ? tt('Discard them for good') : tt('Discard the others…') }}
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
