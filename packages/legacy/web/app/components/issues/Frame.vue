<script setup lang="ts">
import { useIssueWorkspace } from '~/composables/issues/useIssueWorkspace'
import { useIssuesStore } from '~/stores/issues.store'
import { storeToRefs } from 'pinia'
import {
  BoardScope,
  cardsByStage,
  CardOutputStatus,
  CardPriority,
  externalNote,
  outputNote,
  priorityLabel,
  PRIORITIES,
  ProjectScope,
  type Card
} from '~/lib/issues/types'

const issues = useIssuesStore()
const state = ref<{
  openId?: string
  editing?: 'board' | 'newProject' | 'project'
  over?: string
  dragging?: Card
}>({})
const route = useRoute()
const { projects, boards, board, cards, list, views } = storeToRefs(issues)
const {
  projectId, boardId, project, loaded, loadingBoards, error, shared, canManage, syncing,
  loadProjects, selectProject, selectBoard, drafts, commands,
  mode, fields, applyView, removeView, confirmingView, removing
} = useIssueWorkspace()

const extraFilters = computed(() => {
  const { labels, priorities, assignees, extra } = fields.value
  const items: { label: string, remove: () => void }[] = [
    ...labels.map((label, index) => ({ label, remove: () => labels.splice(index, 1) })),
    ...priorities.map((value, index) => ({ label: priorityLabel(value), remove: () => priorities.splice(index, 1) })),
    ...assignees.map((id, index) => ({ label: '@' + id, remove: () => assignees.splice(index, 1) }))
  ]
  const names = { boardId: tt('Board'), stageId: tt('Stage'), sessionId: tt('Session'), dueBefore: tt('Due before'), unassigned: tt('Unassigned'), blocked: tt('Blocked') }
  for (const key of Object.keys(names) as (keyof typeof names)[]) {
    const value = extra[key]
    if (value) items.push({ label: value === true ? names[key] : names[key] + ' · ' + value, remove: () => {
      fields.value.extra = Object.fromEntries(Object.entries(extra).filter(([name]) => name !== key))
    } })
  }
  return items
})

function openCreatedProject(id: string) {
  projectId.value = id
  state.value.editing = undefined
  return loadProjects()
}

function clearDrag() {
  state.value.dragging = undefined
  state.value.over = undefined
}

watch([boardId, mode], clearDrag)
watch(() => issues.connection, () => {
  state.value.openId = undefined
  state.value.editing = undefined
})

const columns = computed(() => {
  const current = board.value
  if (!current) return []
  const grouped = cardsByStage(current.stages, cards.value)
  return current.stages.map(stage => ({
    stage,
    rows: grouped[stage.id] ?? [],
    draft: drafts.card(current.id, stage.id)
  }))
})

function onDragStart(e: DragEvent, c: Card) {
  state.value.dragging = c
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', c.key)
  }
}

function onDrop(stageId: string, beforeCardId = '') {
  const c = state.value.dragging
  clearDrag()
  if (c) void commands.move(c, stageId, beforeCardId)
}

const priorityOptions = [{ value: '', label: tt('Any priority') }, ...PRIORITIES.map(p => ({ value: String(p.value), label: p.label }))]
const sortOptions = [
  { value: 'updated', label: tt('Recently updated') },
  { value: 'created', label: tt('Recently created') },
  { value: 'priority', label: tt('Priority') },
  { value: 'due', label: tt('Due date') }
]
const projectOptions = computed(() => projects.value.map(p => ({ value: p.id, label: `${p.metadata?.ticker} · ${p.metadata?.name}` })))
const boardOptions = computed(() => boards.value.map(b => ({ value: b.id, label: b.scope === BoardScope.PERSONAL ? tt('{0} (yours)', [b.name]) : b.name })))
const stageName = (id: string) => board.value?.stages.find(s => s.id === id)?.name ?? ''
const MODES = [{ value: 'board', label: tt('Board') }, { value: 'list', label: tt('List') }] as const
if (typeof route.query.card === 'string') state.value.openId = route.query.card
await loadProjects()
</script>

<template>
  <PageShell
    :title="tt('Issues')"
    :scroll="false"
  >
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <UiTabs
          v-model="mode"
          :tabs="MODES"
          :label="tt('View')"
        />
        <span class="flex-1" />
        <span
          v-if="project?.metadata?.logo && !project.metadata.logo.startsWith('http')"
          aria-hidden="true"
        >{{ project.metadata.logo }}</span>
        <img
          v-else-if="project?.metadata?.logo"
          :src="project.metadata.logo"
          alt=""
          class="size-5"
        >
        <span
          v-if="project?.metadata?.color"
          class="size-2.5 rounded-full"
          :style="{ background: project.metadata.color }"
          aria-hidden="true"
        />
        <div
          v-if="projectOptions.length"
          class="w-[220px] shrink-0"
        >
          <UiSelect
            :model-value="projectId"
            :options="projectOptions"
            :aria-label="tt('Project')"
            @update:model-value="selectProject"
          />
        </div>
        <UiButton
          size="sm"
          variant="ghost"
          @click="state.editing = state.editing === 'project' ? undefined : 'project'"
        >
          {{ tt('Project settings') }}
        </UiButton>
        <UiButton
          size="sm"
          variant="ghost"
          @click="state.editing = state.editing === 'newProject' ? undefined : 'newProject'"
        >
          {{ tt('New project') }}
        </UiButton>
      </div>

      <UiNotice
        v-if="error"
        variant="error"
      >
        {{ error }}
        <button
          type="button"
          class="underline"
          @click="loadProjects"
        >
          {{ tt('Retry') }}
        </button>
      </UiNotice>

      <IssuesProjectForm
        v-if="state.editing === 'project' && project"
        :key="project.id"
        :project="project"
        @close="state.editing = undefined"
        @changed="loadProjects"
      />
      <IssuesProjectForm
        v-else-if="state.editing === 'newProject'"
        @close="state.editing = undefined"
        @created="openCreatedProject"
      />

      <div
        v-if="mode === 'board'"
        class="flex flex-wrap items-center gap-2"
      >
        <div
          v-if="boardOptions.length"
          class="w-[220px] shrink-0"
        >
          <UiSelect
            :model-value="boardId"
            :options="boardOptions"
            :aria-label="tt('Board')"
            @update:model-value="selectBoard"
          />
        </div>
        <UiButton
          v-if="board?.canConfigure"
          size="sm"
          variant="ghost"
          @click="state.editing = state.editing === 'board' ? undefined : 'board'"
        >
          {{ tt('Board settings') }}
        </UiButton>
        <UiButton
          v-if="board"
          size="sm"
          variant="ghost"
          :disabled="syncing"
          @click="commands.sync"
        >
          {{ tt('Sync now') }}
        </UiButton>
        <span class="flex-1" />
        <form
          class="flex items-center gap-2"
          @submit.prevent="drafts.board.submit"
        >
          <UiInput
            v-model="drafts.board.text"
            :placeholder="tt('New board')"
            :aria-label="tt('New board')"
            class="w-38"
          />
          <label
            v-if="canManage"
            class="flex items-center gap-1.5 text-[12px] text-toned"
          >
            <UiToggle
              v-model="shared"
              :label="tt('Shared with the project')"
            />
            {{ tt('Shared') }}
          </label>
          <UiButton
            size="sm"
            type="submit"
            :disabled="drafts.board.pending || !drafts.board.text.trim()"
          >
            {{ tt('Add') }}
          </UiButton>
        </form>
      </div>

      <div
        v-else
        class="flex flex-wrap items-center gap-2"
      >
        <UiInput
          v-model="fields.query"
          type="search"
          icon="search"
          :placeholder="tt('Search issues')"
          :aria-label="tt('Search issues')"
          class="w-56"
        />
        <div class="w-[130px] shrink-0">
          <UiSelect
            v-model="fields.priority"
            :options="priorityOptions"
            :aria-label="tt('Priority')"
          />
        </div>
        <UiInput
          v-model="fields.label"
          :placeholder="tt('Label')"
          :aria-label="tt('Label')"
          class="w-28"
        />
        <label class="flex items-center gap-1.5 text-[12px] text-toned">
          <UiToggle
            v-model="fields.mine"
            :label="tt('Assigned to me')"
          />
          {{ tt('Mine') }}
        </label>
        <div class="w-[150px] shrink-0">
          <UiSelect
            v-model="fields.sort"
            :options="sortOptions"
            :aria-label="tt('Sort')"
          />
        </div>
        <span class="flex-1" />
        <form
          class="flex items-center gap-2"
          @submit.prevent="drafts.view.submit"
        >
          <UiInput
            v-model="drafts.view.text"
            :placeholder="tt('Save this view as')"
            :aria-label="tt('Name of the view')"
            class="w-32"
          />
          <UiButton
            size="sm"
            type="submit"
            :disabled="drafts.view.pending || !drafts.view.text.trim()"
          >
            {{ tt('Save') }}
          </UiButton>
        </form>
      </div>
      <div
        v-if="mode === 'list' && extraFilters.length"
        class="flex flex-wrap gap-2 text-[12px]"
      >
        <button
          v-for="(item, index) in extraFilters"
          :key="index"
          type="button"
          class="border border-line px-2"
          :aria-label="tt('Remove {0}', [item.label])"
          @click="item.remove()"
        >
          {{ item.label }} ×
        </button>
      </div>
      <div
        v-if="mode === 'list' && views.length"
        class="flex flex-wrap items-center gap-1.5"
      >
        <span
          v-for="v in views"
          :key="v.id"
          class="flex items-center gap-1 border border-line px-2 py-0.5 text-[12px] text-toned"
        >
          <button
            type="button"
            class="hover:text-strong"
            @click="applyView(v)"
          >{{ v.name }}</button>
          <button
            v-if="confirmingView !== v.id"
            type="button"
            class="text-muted hover:text-strong"
            :aria-label="tt('Remove {0}', [v.name])"
            :disabled="removing.has(v.id)"
            @click="confirmingView = v.id"
          >×</button>
          <template v-else>
            <button
              type="button"
              class="text-bad"
              :aria-label="tt('Confirm delete')"
              :disabled="removing.has(v.id)"
              @click="removeView(v)"
            >{{ tt('Confirm delete') }}</button>
            <button
              type="button"
              :disabled="removing.has(v.id)"
              @click="confirmingView = ''"
            >{{ tt('Cancel') }}</button>
          </template>
        </span>
      </div>

      <IssuesBoardForm
        v-if="state.editing === 'board' && board"
        :key="board.id"
        :board="board"
        :project="project"
        @close="state.editing = undefined"
        @changed="() => { state.editing = undefined; loadProjects() }"
      />
    </div>

    <div
      v-if="mode === 'board'"
      class="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2"
    >
      <UiEmpty
        v-if="loaded && !loadingBoards && !board"
        :title="tt('This project has no board you can see yet. Add one above.')"
      />
      <div
        v-for="{ stage: s, rows, draft } in columns"
        :key="s.id"
        class="flex w-[280px] shrink-0 flex-col border bg-raised/40"
        :class="state.over === s.id ? 'border-accent' : 'border-line'"
        @dragover.prevent="state.over = s.id"
        @dragleave="state.over = state.over === s.id ? undefined : state.over"
        @drop.prevent="onDrop(s.id)"
      >
        <div class="flex flex-col gap-0.5 border-b border-line px-2.5 py-2">
          <h2 class="m-0 text-[12.5px] font-medium text-strong">
            {{ s.name }} <span class="text-muted">· {{ rows.length }}</span>
          </h2>
          <span
            v-for="i in s.inputs"
            :key="i.id"
            class="truncate text-[11px]"
            :class="i.lastError ? 'text-bad' : 'text-muted'"
            :title="i.lastError || i.query"
          >{{ i.lastError ? tt('Input failing: {0}', [i.lastError]) : tt('Source: {0}', [i.query]) }}</span>
          <span
            v-for="o in s.outputs"
            :key="o.id"
            class="truncate text-[11px] text-muted"
          >{{ tt('Sets {0}', [o.fields.map(f => `${f.name}: ${f.value}`).join(', ') || tt('a comment')]) }}</span>
        </div>
        <div class="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-1.5">
          <article
            v-for="c in rows"
            :key="c.id"
            :draggable="board?.canEdit && !commands.moving(c.id)"
            class="relative flex cursor-pointer flex-col gap-1 border border-line bg-default p-2 hover:border-line-strong"
            :class="state.dragging?.id === c.id ? 'opacity-50' : ''"
            @dragstart="onDragStart($event, c)"
            @dragend="clearDrag"
            @dragover.prevent
            @drop.prevent.stop="onDrop(s.id, c.id)"
          >
            <span class="flex items-center gap-1.5 text-[11px] text-muted">
              <AppExternalLink
                v-if="c.external?.url"
                as="button"
                class="relative z-10 hover:underline"
                :href="c.external.url"
              >{{ c.key }}</AppExternalLink>
              <span v-else>{{ c.key }}</span>
              <span
                v-if="c.priority === CardPriority.URGENT || c.priority === CardPriority.HIGH"
                class="border border-bad px-1 leading-[14px] text-bad"
              >{{ priorityLabel(c.priority) }}</span>
              <span v-if="c.commentCount">{{ tt('{0} comments', [c.commentCount]) }}</span>
            </span>
            <button
              type="button"
              class="text-left text-[13px] text-strong after:absolute after:inset-0"
              @click="state.openId = c.id"
            >
              {{ c.title }}
            </button>
            <span
              v-if="c.labels.length"
              class="flex flex-wrap gap-1"
            >
              <span
                v-for="l in c.labels"
                :key="l"
                class="border border-default px-1 text-[10px] leading-[14px] text-muted"
              >{{ l }}</span>
            </span>
            <span
              v-if="externalNote(c)"
              class="text-[11px] text-bad"
            >{{ externalNote(c) }}</span>
            <span
              v-if="outputNote(c).text"
              class="flex items-center gap-1.5 text-[11px]"
              :class="outputNote(c).bad ? 'text-bad' : 'text-muted'"
              role="status"
            >
              {{ outputNote(c).text }}
              <button
                v-if="c.output?.status === CardOutputStatus.FAILED"
                type="button"
                class="relative z-10 text-accent hover:underline"
                :disabled="commands.retrying(c.id)"
                @click.stop="commands.retryOutput(c.id)"
              >{{ tt('Retry') }}</button>
            </span>
          </article>
        </div>
        <form
          v-if="board?.canEdit"
          class="border-t border-line p-1.5"
          :aria-busy="draft.pending"
          @submit.prevent="draft.submit()"
        >
          <UiInput
            v-model="draft.text"
            :placeholder="tt('Add an issue')"
            :aria-label="tt('Add an issue to {0}', [s.name])"
            variant="plain"
            class="w-full"
          />
        </form>
      </div>
    </div>

    <div
      v-else
      class="min-h-0 flex-1 overflow-y-auto pb-2"
    >
      <UiEmpty
        v-if="!list.length"
        :title="tt('Nothing matches.')"
      />
      <button
        v-for="c in list"
        :key="c.id"
        type="button"
        class="flex w-full items-center gap-3 border-b border-line px-1 py-2 text-left hover:bg-hover"
        @click="state.openId = c.id"
      >
        <span class="w-[90px] shrink-0 text-[11.5px] text-muted">{{ c.key }}</span>
        <span class="min-w-0 flex-1 truncate text-[13px] text-strong">{{ c.title }}</span>
        <span
          v-if="outputNote(c).bad"
          class="shrink-0 text-[11px] text-bad"
        >{{ tt('Output failed') }}</span>
        <span class="w-[110px] shrink-0 truncate text-[11.5px] text-muted">{{ stageName(c.stageId) }}</span>
        <span class="w-[60px] shrink-0 text-[11.5px] text-muted">{{ priorityLabel(c.priority) }}</span>
      </button>
    </div>

    <IssuesDetail
      v-if="state.openId && issues.connection"
      :id="state.openId"
      :key="state.openId"
      :project-scope="project?.scope ?? ProjectScope.PERSONAL"
      @close="state.openId = undefined"
      @changed="commands.refresh"
    />
  </PageShell>
</template>
