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
  type InboxItem,
  type InboxRow
} from '~/lib/inbox/types'

const { openSession: select } = useSessionNavigation()
const inbox = useInboxStore()
const { view } = storeToRefs(inbox)
const only = ref<InboxGroup | undefined>()
const { replies, markRead, stop, error } = useInboxActions()

const rows = computed<InboxRow[]>(() => inboxRows(view.value, only.value))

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
  select(item.sessionId)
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
      <UiTabs
        v-model="only"
        :tabs="filters"
        :label="tt('Groups')"
      />
      <span class="flex-1" />
      <UiButton
        size="md"
        @click="error = undefined; inbox.refresh()"
      >
        {{ tt('Refresh') }}
      </UiButton>
    </div>
    <p class="m-0 text-[12.5px] text-muted">
      {{ tt('Everything that needs you, from all your computers and always-on machines: questions, permission requests and plans to approve. Answer here, or open the session.') }}
    </p>
    <UiNotice
      v-if="error || inbox.error"
      variant="error"
    >
      {{ error || inbox.error }}
    </UiNotice>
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
      <UiEmpty
        v-else-if="row.kind === 'empty'"
        :key="row.key"
        class="py-1"
        :title="tt('Nothing here.')"
      />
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
        </div>
      </article>
    </VList>
  </PageShell>
</template>
