<script setup lang="ts">
import { useInboxActions } from '~/composables/inbox/useInboxActions'
import { useSessionNavigation } from '~/composables/session/useSessionNavigation'
import { storeToRefs } from 'pinia'
import { useInboxStore } from '~/stores/inbox.store'
import { VList } from 'virtua/vue'
import {
  deviceText,
  groupTitle,
  INBOX_GROUPS,
  inboxRows,
  InboxGroup,
  itemLine,
  nextToLoad,
  type InboxItem
} from '~/lib/inbox/types'

const props = defineProps<{ serverOnly?: boolean }>()
const emit = defineEmits<{ select: [id: string] }>()
const { openSession: select } = useSessionNavigation()
const inbox = useInboxStore()
const { view } = storeToRefs(inbox)
const only = ref<InboxGroup | undefined>()
const { replies, markRead, stop, error } = useInboxActions()

const rows = computed(() => inboxRows(view.value, only.value))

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

function openSession(item: InboxItem) {
  if (item.unread) void markRead(item).run()
  if (props.serverOnly) return emit('select', item.sessionId)
  select(item.sessionId)
}

const filters = computed(() => [
  { value: undefined, label: tt('All') },
  ...INBOX_GROUPS.map(g => ({ value: g, label: groupTitle(g), count: view.value.counts.get(g)?.total ?? 0 }))
])

const loading = computed(() => INBOX_GROUPS.some(group =>
  (only.value === undefined || only.value === group) && !view.value.groups.get(group)?.loaded
))
const next = computed(() => nextToLoad(view.value, only.value))

watch(() => {
  if (rows.value.length || next.value === undefined) return
  return view.value.groups.get(next.value)?.next
}, (token) => {
  if (token) void inbox.loadMore(only.value)
}, { flush: 'post' })
</script>

<template>
  <PageShell
    :title="tt('Inbox')"
    :scroll="false"
  >
    <div class="flex items-start justify-between gap-2">
      <UiTabs
        v-model="only"
        :tabs="filters"
        :label="tt('Groups')"
      />
      <UiButton
        class="size-7 justify-center"
        variant="ghost"
        tone="muted"
        :aria-label="tt('Refresh')"
        :title="tt('Refresh')"
        @click="error = undefined; inbox.refresh()"
      >
        <UiIcon
          name="refresh"
          :size="14"
        />
      </UiButton>
    </div>
    <UiNotice
      v-if="error || inbox.error"
      variant="error"
    >
      {{ error || inbox.error }}
    </UiNotice>
    <div
      v-if="!rows.length && !inbox.error && (loading || next !== undefined)"
      class="flex flex-1 items-center justify-center"
    >
      <UiLoader variant="inline" />
    </div>
    <UiEmpty
      v-else-if="!rows.length && !inbox.error"
      class="rounded-box bg-strong/5 px-4 py-5 text-center"
      :title="only === undefined ? tt('Your inbox is empty.') : tt('No sessions in this group.')"
      :description="tt('Review questions, permissions and plans from all your machines here.')"
    />
    <VList
      v-else-if="rows.length"
      :key="only"
      ref="list"
      v-slot="{ item: row }"
      :data="rows"
      class="min-h-0 flex-1"
      @scroll="onScroll"
    >
      <h2
        v-if="row.kind === 'group'"
        :key="row.key"
        class="m-0 flex items-center gap-2 pb-2 text-sm font-semibold text-strong"
        :class="{ 'pt-4': row !== rows[0] }"
      >
        <UiIcon
          v-if="row.group === InboxGroup.FAILED"
          name="alert"
          class="text-bad"
          :size="14"
        />
        <UiIcon
          v-else-if="row.group === InboxGroup.FINISHED"
          name="check"
          class="text-ok"
          :size="14"
        />
        <UiIcon
          v-else-if="row.group === InboxGroup.RUNNING"
          name="play"
          class="text-accent"
          :size="14"
        />
        <UiIcon
          v-else
          name="clock"
          class="text-accent"
          :size="14"
        />
        {{ groupTitle(row.group) }}
        <span class="font-normal text-muted">{{ row.total }}</span>
        <span
          v-if="row.unread"
          class="ml-auto text-xs font-normal text-accent"
        >{{ tt('{0} new', [row.unread]) }}</span>
      </h2>
      <article
        v-else
        :key="row.key"
        :aria-label="row.item.title"
        class="rounded-box bg-strong/5 mb-2 flex flex-col gap-2 px-4 py-3 text-sm"
      >
        <div class="flex items-center gap-2">
          <span
            v-if="row.item.unread"
            class="size-1.5 shrink-0 rounded-full bg-accent"
            :aria-label="tt('Unread')"
          />
          <button
            class="min-w-0 flex-1 text-left wrap-anywhere font-medium text-strong hover:underline"
            @click="openSession(row.item)"
          >
            {{ row.item.title || row.item.sessionId }}
          </button>
        </div>
        <details
          v-if="row.item.error && !row.item.requests.length"
          class="text-xs text-muted"
        >
          <summary class="cursor-pointer wrap-anywhere hover:text-strong">
            {{ itemLine(row.item) }}
          </summary>
          <pre class="m-0 mt-2 rounded-control bg-default p-3 whitespace-pre-wrap wrap-anywhere select-text">{{ row.item.error }}</pre>
        </details>
        <p
          v-else-if="itemLine(row.item)"
          class="m-0 line-clamp-2 text-xs wrap-anywhere text-muted"
        >
          {{ itemLine(row.item) }}
        </p>
        <div
          v-if="row.item.agents.length"
          class="flex flex-wrap gap-1.5 text-xs text-muted"
        >
          <span
            v-for="a in row.item.agents.slice(-4)"
            :key="a.id"
            class="rounded-control bg-default px-1.5"
          >{{ a.name }}</span>
        </div>
        <div class="flex flex-wrap items-center justify-end gap-1.5">
          <span
            class="mr-auto flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted max-sm:basis-full"
            :title="[deviceText(row.item), row.item.deviceId].filter(Boolean).join(' · ')"
          >
            <UiIcon
              :name="row.item.remote ? 'server' : 'monitor'"
              :size="13"
            />
            <span class="truncate">{{ deviceText(row.item) }}</span>
          </span>
          <div
            v-if="(!serverOnly || !row.item.projectRun) && row.item.requests.length && replies(row.item).length"
            class="order-first flex w-full flex-wrap gap-1.5"
          >
            <UiButton
              v-for="(reply, index) in replies(row.item)"
              :key="index"
              size="sm"
              :variant="reply.variant"
              :tone="reply.tone"
              :disabled="reply.pending"
              :title="reply.title"
              @click="reply.run()"
            >
              {{ reply.label }}
            </UiButton>
          </div>
          <UiButton
            v-if="!((serverOnly || row.item.remote) && row.item.projectRun) && row.item.open && (row.item.working || row.item.requests.length)"
            size="sm"
            variant="ghost"
            tone="danger"
            :disabled="stop(row.item.sessionId).pending"
            @click="stop(row.item.sessionId).run()"
          >
            {{ tt('Stop') }}
          </UiButton>
          <UiButton
            size="sm"
            variant="ghost"
            tone="muted"
            :disabled="markRead(row.item).pending"
            @click="markRead(row.item).run()"
          >
            {{ row.item.unread ? tt('Mark read') : tt('Mark unread') }}
          </UiButton>
          <UiButton
            size="sm"
            @click="openSession(row.item)"
          >
            {{ tt('Open') }}
          </UiButton>
        </div>
      </article>
    </VList>
  </PageShell>
</template>
