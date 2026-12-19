<script setup lang="ts">
import { resolveDiffTabs, type DiffMode } from '~/lib/files/diff.mode'
import { useViewChoice } from '~/composables/settings/useViewChoice'
import type { PanelControls } from '~~/modules/ui/types'
import { useSessionDiff } from '~/composables/review/useSessionDiff'
import type { SessionState } from '~/lib/session/types'
import { useDiffReview } from '~/composables/review/useDiffReview'
import { VList } from 'virtua/vue'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()
const { comments, onReply, threadOf, pending, retry } = useDiffReview(() => props.session)
const {
  sid, live, base, refreshing, review, groups, totals, rows,
  refresh, pickBase, toggleViewed, setCollapsed, showMore
} = useSessionDiff(() => props.session)
const remote = computed<boolean>(() => !!props.session.meta.remote)

const baseTitle = computed(() => live.value?.baseLabel ? `${live.value.baseLabel} → ${live.value.headLabel || 'working tree'}` : '')

const view = useViewChoice('diff')
const viewMenu = ref<boolean>(false)
const tabs = computed(resolveDiffTabs)
function setView(mode: DiffMode) {
  view.value = mode
  viewMenu.value = false
}

// Show: scroll to one file's changes (expanded), or to the top for the whole diff.
const list = ref<InstanceType<typeof VList> | null>(null)
const { target: showTarget } = useShow()
watch(showTarget, async (t) => {
  if (t?.kind !== 'diff') return
  showTarget.value = null
  if (t.path) setCollapsed(t.path, false)
  await nextTick()
  const at = t.path ? rows.value.findIndex(r => r.kind === 'file' && r.group.path === t.path) : -1
  list.value?.scrollToIndex(Math.max(at, 0))
}, { immediate: true })
</script>

<template>
  <UiPanel
    :label="tt('Changes')"
    :controls="controls"
    :refresh="remote ? undefined : { label: tt('Refresh'), pending: refreshing }"
    @refresh="refresh"
  >
    <template #title>
      <span
        v-if="!baseTitle"
        class="font-display text-[13px] text-strong"
      >{{ tt('Changes') }}</span>
      <DiffComparison
        v-else
        :session-id="sid"
        :remote="remote"
        :title="baseTitle"
        :base="base"
        @pick="pickBase"
      />
      <span
        v-if="live?.large"
        class="ml-1.5 shrink-0 border border-line px-1.5 py-px text-[11px] text-muted"
        :title="tt('A large diff: files stay collapsed until you open them')"
      >{{ tt('Large diff') }}</span>
    </template>
    <template #actions>
      <UiMenu
        v-model:open="viewMenu"
        :label="tt('Diff view')"
        size="sm"
      >
        <template #trigger>
          <UiIconButton
            icon="list"
            :label="tt('Diff view')"
            :size="30"
            :pressed="viewMenu"
          />
        </template>
        <UiMenuItem
          v-for="tab in tabs"
          :key="tab.value"
          role="menuitemradio"
          :checked="view === tab.value"
          reserve
          @click="setView(tab.value)"
        >
          {{ tab.label }}
        </UiMenuItem>
      </UiMenu>
    </template>
    <div
      v-for="draft in pending"
      :key="draft.uuid"
      role="status"
      class="flex items-center gap-2 border-b border-line p-3 text-xs"
    >
      <span class="min-w-0 flex-1">
        {{ draft.sending ? tt('Sending comment…') : tt('Delivery unconfirmed. Check the chat before retrying.') }}
        <span
          class="block truncate select-text"
          :title="draft.message"
        >{{ draft.comments.map(comment => comment.text).join(' · ') }}</span>
      </span>
      <UiButton
        v-if="!draft.sending"
        @click="retry(draft)"
      >
        {{ tt('Retry') }}
      </UiButton>
    </div>
    <UiEmpty
      v-if="!groups.length"
      variant="panel"
      icon="diff"
      :title="tt('No changes yet')"
      :description="live ? tt('Files changed in this session show up here for review.') : tt('Edits the agent makes in this session show up here for review.')"
    />
    <VList
      v-else
      :key="sid"
      ref="list"
      v-slot="{ item: row }"
      :data="rows"
      class="min-h-0 flex-1"
    >
      <div
        v-if="row.kind === 'summary'"
        class="flex items-center gap-[9px] border-b border-default bg-surface px-3 py-[7px] text-[12px]"
      >
        <span class="flex-1 text-strong">{{ tt('{0} files changed', [groups.length]) }}</span>
        <span class="text-ok">+{{ totals.add }}</span>
        <span class="text-bad">−{{ totals.del }}</span>
      </div>
      <div
        v-else-if="row.kind === 'truncated'"
        class="border-b border-default px-3 py-[5px] text-[12px] text-muted"
      >
        {{ tt('Too many changed files: showing the first {0}.', [groups.length]) }}
      </div>
      <section
        v-else
        :key="row.group.path"
        class="border-b border-default"
      >
        <DiffFileHeader
          :group="row.group"
          :hunks="row.file.hunks"
          :cwd="session.meta.cwd"
          :viewed="!!review.viewed[row.group.path]"
          :collapsed="row.file.collapsed"
          @toggle="setCollapsed(row.group.path, !row.file.collapsed)"
          @viewed="toggleViewed(row.group.path)"
        />
        <div
          v-if="row.file.message"
          class="px-3 py-2 text-[12px] text-muted"
        >
          {{ row.file.message }}
        </div>
        <template v-else-if="!row.file.collapsed">
          <DiffView
            v-model:comments="comments"
            :path="row.group.path"
            :hunks="row.file.visible"
            :mode="view"
            :thread-of="threadOf"
            bare
            commentable
            @reply="onReply"
          />
          <button
            v-if="row.file.hidden"
            type="button"
            class="w-full border-t border-default px-3 py-1.5 text-left text-[12px] text-muted hover:bg-hover"
            @click="showMore(row.group.path)"
          >
            {{ tt('Show {0} more of {1} lines', [row.file.next, row.file.hidden]) }}
          </button>
        </template>
      </section>
    </VList>
  </UiPanel>
</template>
