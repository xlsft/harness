<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useInboxStore } from '~/stores/inbox.store'
import { VList } from 'virtua/vue'
import {
  deviceText,
  groupTitle,
  INBOX_GROUPS,
  inboxRows,
  InboxGroup,
  InboxRequest_Kind,
  itemLine,
  type InboxItem,
  type InboxRequest,
  type InboxRow
} from '~/lib/inbox/types'

const store = useSessionStore()
const inbox = useInboxStore()
const { view } = storeToRefs(inbox)
const only = ref<InboxGroup | undefined>()
const state = ref<{ error?: string, busy?: string }>({})

const rows = computed<InboxRow[]>(() => inboxRows(view.value, only.value))

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
const list = ref<InstanceType<typeof VList>>()
function onScroll(offset: number) {
  const l = list.value
  if (!l) return
  if (offset + l.viewportSize > l.scrollSize - 600) void inbox.loadMore(only.value)
}

onMounted(() => {
  void inbox.start()
})
onUnmounted(inbox.stop)

async function act(key: string, fn: () => Promise<unknown>) {
  state.value.busy = key
  try {
    await fn()
    state.value.error = undefined
  } catch (err) {
    state.value.error = message(err)
  } finally {
    state.value.busy = undefined
  }
}

function markRead(it: InboxItem, read = true) {
  void act(`read:${it.sessionId}`, () => inbox.markRead(it.sessionId, read))
}

function openSession(it: InboxItem) {
  if (it.unread) markRead(it)
  store.open(it.sessionId)
  navigateTo({ path: '/' })
}

function allow(it: InboxItem, r: InboxRequest, always = false) {
  void act(`${it.sessionId}:${r.requestId}`, () => inbox.allow(it.sessionId, r, always))
}

function deny(it: InboxItem, r: InboxRequest) {
  void act(`${it.sessionId}:${r.requestId}`, () => inbox.deny(it.sessionId, r.requestId))
}

// A question with one single-choice part can be answered here; anything more opens the session.
const quickQuestion = (r: InboxRequest) => r.kind === InboxRequest_Kind.QUESTION && r.questions.length === 1 && !r.questions[0]!.multiSelect && r.questions[0]!.options.length > 0

function answer(it: InboxItem, r: InboxRequest, option: string) {
  void act(`${it.sessionId}:${r.requestId}`, () => inbox.answer(it.sessionId, r.requestId, option))
}

function approvePlan(it: InboxItem, r: InboxRequest) {
  void act(`${it.sessionId}:${r.requestId}`, () => inbox.approvePlan(it.sessionId, r.requestId))
}

function resumeRun(it: InboxItem) {
  const run = it.projectRun
  if (!run) return
  void act(`run:${run.id}`, () => inbox.resume(it.sessionId, run.id))
}

function stop(it: InboxItem) {
  void act(`stop:${it.sessionId}`, () => inbox.interrupt(it.sessionId))
}

const filters = computed(() => [
  { value: undefined, label: tt('All') },
  ...INBOX_GROUPS.map(g => ({ value: g, label: groupTitle(g), count: view.value.counts.get(g)?.total ?? 0 }))
])

const tone = (g: InboxGroup) => g === InboxGroup.NEEDS_INPUT ? 'border-l-accent' : g === InboxGroup.FAILED ? 'border-l-bad' : 'border-l-default'
</script>

<template>
  <PageShell
    :title="tt('Inbox')"
    :scroll="false"
  >
    <div class="flex flex-wrap items-center gap-2">
      <div
        role="tablist"
        :aria-label="tt('Groups')"
        class="flex flex-wrap gap-1.5"
      >
        <button
          v-for="f in filters"
          :key="String(f.value)"
          role="tab"
          :aria-selected="only === f.value"
          class="border px-2.5 py-[3px] text-[11.5px]"
          :class="only === f.value ? 'border-accent text-strong' : 'border-line text-muted hover:bg-hover'"
          @click="only = f.value"
        >
          {{ f.label }}<span
            v-if="'count' in f"
            class="ml-1 text-muted"
          >{{ f.count }}</span>
        </button>
      </div>
      <span class="flex-1" />
      <UiButton
        size="md"
        @click="state.error = undefined; inbox.refresh()"
      >
        {{ tt('Refresh') }}
      </UiButton>
    </div>
    <p class="m-0 text-[12.5px] text-muted">
      {{ tt('Everything that needs you, from all your computers and always-on machines: questions, permission requests and plans to approve. Answer here, or open the session.') }}
    </p>
    <p
      v-if="state.error || inbox.error"
      role="alert"
      class="m-0 border border-l-2 border-default border-l-bad px-2.5 py-1.5 text-[12.5px] text-toned"
    >
      {{ state.error || inbox.error }}
    </p>
    <VList
      ref="list"
      v-slot="{ item: row }"
      :data="rows"
      class="min-h-0 flex-1"
      @scroll="onScroll"
    >
      <div
        v-if="row.kind === 'group'"
        :key="row.key"
        class="flex items-baseline gap-2 pt-4 pb-1.5 text-[12px] font-semibold text-strong"
      >
        {{ groupTitle(row.group) }}
        <span class="font-normal text-muted">{{ row.total }}</span>
        <span
          v-if="row.unread"
          class="font-normal text-accent"
        >{{ tt('{0} new', [row.unread]) }}</span>
      </div>
      <p
        v-else-if="row.kind === 'empty'"
        :key="row.key"
        class="m-0 py-1 text-[12px] text-muted"
      >
        {{ tt('Nothing here.') }}
      </p>
      <article
        v-else
        :key="row.key"
        :aria-label="row.item.title"
        class="mb-1.5 flex flex-col gap-1.5 border border-l-2 border-default px-3 py-2 text-[12.5px]"
        :class="tone(row.item.group)"
      >
        <div class="flex items-center gap-2">
          <span
            v-if="row.item.unread"
            class="size-1.5 shrink-0 bg-accent"
            :aria-label="tt('Unread')"
          />
          <button
            class="min-w-0 flex-1 truncate text-left font-medium text-strong hover:underline"
            @click="openSession(row.item)"
          >
            {{ row.item.title || row.item.sessionId }}
          </button>
          <span class="shrink-0 text-[11.5px] text-muted">{{ deviceText(row.item) }}</span>
        </div>
        <p class="m-0 line-clamp-2 text-toned">
          {{ itemLine(row.item) }}
        </p>
        <div
          v-if="row.item.agents.length"
          class="flex flex-wrap gap-1.5 text-[11px] text-muted"
        >
          <span
            v-for="a in row.item.agents.slice(-4)"
            :key="a.id"
            class="border border-line px-1.5"
          >{{ a.name }}</span>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <template
            v-for="r in row.item.requests.slice(0, 1)"
            :key="r.requestId"
          >
            <template v-if="r.kind === InboxRequest_Kind.PERMISSION && row.item.open">
              <UiButton
                variant="primary"
                size="sm"
                :disabled="state.busy === `${row.item.sessionId}:${r.requestId}`"
                @click="allow(row.item, r)"
              >
                {{ tt('Allow') }}
              </UiButton>
              <UiButton
                v-if="r.suggestedRules.length && !r.oneTimeOnly"
                size="sm"
                :disabled="state.busy === `${row.item.sessionId}:${r.requestId}`"
                :title="r.suggestedRules[0]"
                @click="allow(row.item, r, true)"
              >
                {{ tt('Always allow') }}
              </UiButton>
              <UiButton
                size="sm"
                tone="danger"
                :disabled="state.busy === `${row.item.sessionId}:${r.requestId}`"
                @click="deny(row.item, r)"
              >
                {{ tt('Deny') }}
              </UiButton>
            </template>
            <template v-else-if="quickQuestion(r) && row.item.open">
              <UiButton
                v-for="o in r.questions[0]!.options"
                :key="o"
                size="sm"
                :disabled="state.busy === `${row.item.sessionId}:${r.requestId}`"
                @click="answer(row.item, r, o)"
              >
                {{ o }}
              </UiButton>
            </template>
            <UiButton
              v-else-if="r.kind === InboxRequest_Kind.PLAN && row.item.open"
              variant="primary"
              size="sm"
              @click="approvePlan(row.item, r)"
            >
              {{ tt('Approve plan') }}
            </UiButton>
            <UiButton
              v-else-if="r.kind === InboxRequest_Kind.PROJECT_RUN"
              variant="primary"
              size="sm"
              @click="resumeRun(row.item)"
            >
              {{ tt('Resume the helpers') }}
            </UiButton>
          </template>
          <span class="flex-1" />
          <UiButton
            size="sm"
            variant="ghost"
            @click="openSession(row.item)"
          >
            {{ tt('Open') }}
          </UiButton>
          <UiButton
            v-if="row.item.open && (row.item.working || row.item.requests.length)"
            size="sm"
            variant="ghost"
            tone="danger"
            @click="stop(row.item)"
          >
            {{ tt('Stop') }}
          </UiButton>
          <UiButton
            size="sm"
            variant="ghost"
            tone="muted"
            @click="markRead(row.item, !row.item.unread)"
          >
            {{ row.item.unread ? tt('Mark read') : tt('Mark unread') }}
          </UiButton>
        </div>
      </article>
    </VList>
  </PageShell>
</template>
