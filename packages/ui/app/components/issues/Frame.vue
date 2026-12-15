<script setup lang="ts">
import { useIssuesStore } from '~/stores/issues.store'
import { storeToRefs } from 'pinia'
import { openExternal } from '~~/modules/platform/desktop'
import { errorText } from '~/lib/library/types'
import {
  BoardScope,
  cardsByStage,
  CardOutputStatus,
  CardPriority,
  externalNote,
  outputNote,
  priorityLabel,
  PRIORITIES,
  ProjectLevel,
  ProjectScope,
  type Card,
  type CardFilterInit,
  type SavedView
} from '~/lib/issues/types'

const issues = useIssuesStore()
const state = ref<{
  error?: string
  openId?: string
  editing?: 'board' | 'newProject' | 'project'
  loaded?: boolean
  over?: string
  dragging?: Card
  mode: 'board' | 'list'
  mine: boolean
  newBoardShared: boolean
}>({ mode: 'board', mine: false, newBoardShared: false })
const route = useRoute()
const { projects, boards, board, cards, list, views } = storeToRefs(issues)
const projectId = ref<string>('')
const boardId = ref<string>('')

const query = ref<string>('')
const priority = ref<string>('')
const label = ref<string>('')
const sort = ref<string>('updated')

const project = computed(() => projects.value.find(p => p.id === projectId.value))
const columns = computed(() => cardsByStage(board.value?.stages ?? [], cards.value))

async function act(fn: () => Promise<unknown>) {
  try {
    await fn()
    state.value.error = undefined
  } catch (e) {
    state.value.error = errorText(e)
  }
}

async function loadProjects() {
  if (!issues.connection) return
  state.value.loaded = undefined
  await act(async () => {
    await Promise.all([issues.loadProjects(), issues.loadViews()])
    if (!projects.value.some(p => p.id === projectId.value)) projectId.value = projects.value[0]?.id ?? ''
    await loadBoards()
    state.value.loaded = true
  })
}

async function loadBoards(selected = boardId.value) {
  const id = projectId.value
  await issues.loadBoards(id)
  if (id !== projectId.value) return
  boardId.value = boards.value.some(b => b.id === selected) ? selected : boards.value[0]?.id ?? ''
  await loadBoard()
}

async function loadBoard() {
  await Promise.all([issues.loadBoard(boardId.value), loadList()])
}

const filter = computed((): CardFilterInit => ({
  projectId: projectId.value,
  query: query.value,
  assigneeIds: state.value.mine ? ['me'] : [],
  priorities: priority.value ? [Number(priority.value) as CardPriority] : [],
  labels: label.value.trim() ? [label.value.trim()] : [],
  sort: sort.value
}))

function loadList() {
  return issues.loadList(state.value.mode === 'list' ? filter.value : undefined)
}

watch(() => issues.connection, () => {
  projectId.value = ''
  boardId.value = ''
  state.value.openId = undefined
  state.value.editing = undefined
  state.value.loaded = undefined
  if (issues.connection) void loadProjects()
})
let timer: ReturnType<typeof setTimeout> | undefined
watch([filter, () => state.value.mode], () => {
  clearTimeout(timer)
  void issues.loadList()
  if (!issues.connection || state.value.mode !== 'list') return
  timer = setTimeout(() => act(loadList), 200)
})
onBeforeUnmount(() => clearTimeout(timer))

const newTitle = ref<Record<string, string>>({})
const addCard = (stageId: string) => act(async () => {
  const title = (newTitle.value[stageId] ?? '').trim()
  if (!title || !board.value) return
  await issues.createCard({ boardId: board.value.id, stageId, title })
  newTitle.value[stageId] = ''
  await loadBoard()
})

const newBoardName = ref<string>('')
const canManage = computed(() => project.value?.level === ProjectLevel.MANAGE)
const addBoard = () => act(async () => {
  if (!newBoardName.value.trim() || !projectId.value) return
  const b = await issues.createBoard({ projectId: projectId.value, scope: state.value.newBoardShared ? BoardScope.SHARED : BoardScope.PERSONAL, name: newBoardName.value.trim() })
  newBoardName.value = ''
  if (b.projectId === projectId.value) await loadBoards(b.id)
})

function onDragStart(e: DragEvent, c: Card) {
  state.value.dragging = c
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', c.key)
  }
}

const moveTo = (c: Card, stageId: string, beforeCardId = '') => act(async () => {
  if (c.id === beforeCardId) return
  try {
    await issues.moveCard(c.id, { stageId, beforeCardId, expectedVersion: c.version })
  } finally {
    await loadBoard()
  }
})

function onDrop(stageId: string, beforeCardId = '') {
  const c = state.value.dragging
  state.value.dragging = undefined
  state.value.over = undefined
  if (c) void moveTo(c, stageId, beforeCardId)
}

const viewName = ref<string>('')
const saveView = () => act(async () => {
  if (!viewName.value.trim()) return
  await issues.saveView(viewName.value.trim(), filter.value)
  viewName.value = ''
  await issues.loadViews()
})

function applyView(v: SavedView) {
  const f = v.filter
  state.value.mode = 'list'
  if (f?.projectId && projectId.value !== f.projectId) {
    projectId.value = f.projectId
    void act(() => loadBoards())
  }
  query.value = f?.query ?? ''
  state.value.mine = (f?.assigneeIds ?? []).includes('me')
  priority.value = f?.priorities?.[0] ? String(f.priorities[0]) : ''
  label.value = f?.labels?.[0] ?? ''
  sort.value = f?.sort || 'updated'
}

const removeView = (v: SavedView) => act(async () => {
  await issues.deleteView(v.id)
  await issues.loadViews()
})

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
        <PageTabs
          v-model="state.mode"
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
            @update:model-value="id => { projectId = String(id); act(() => loadBoards()) }"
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

      <p
        v-if="state.error"
        role="alert"
        class="m-0 border border-l-2 border-default border-l-bad px-2.5 py-1.5 text-[12.5px] text-toned"
      >
        {{ state.error }}
        <button
          type="button"
          class="underline"
          @click="loadProjects"
        >
          {{ tt('Retry') }}
        </button>
      </p>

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
        @created="(id: string) => { projectId = id; state.editing = undefined; loadProjects() }"
      />

      <div
        v-if="state.mode === 'board'"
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
            @update:model-value="id => { boardId = String(id); act(loadBoard) }"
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
          @click="act(async () => { await issues.syncBoard(board!.id); await loadBoard() })"
        >
          {{ tt('Sync now') }}
        </UiButton>
        <span class="flex-1" />
        <form
          class="flex items-center gap-2"
          @submit.prevent="addBoard"
        >
          <input
            v-model="newBoardName"
            :placeholder="tt('New board')"
            :aria-label="tt('New board')"
            class="w-[150px] border border-line bg-transparent px-2 py-1 text-[12.5px] text-strong outline-none focus:border-accent"
          >
          <label
            v-if="canManage"
            class="flex items-center gap-1.5 text-[12px] text-toned"
          >
            <UiToggle
              v-model="state.newBoardShared"
              :label="tt('Shared with the project')"
            />
            {{ tt('Shared') }}
          </label>
          <UiButton
            size="sm"
            type="submit"
            :disabled="!newBoardName.trim()"
          >
            {{ tt('Add') }}
          </UiButton>
        </form>
      </div>

      <div
        v-else
        class="flex flex-wrap items-center gap-2"
      >
        <label class="flex h-8 items-center gap-2 border border-line px-2.5 text-muted focus-within:border-accent">
          <UiIcon
            name="search"
            :size="13"
          />
          <input
            v-model="query"
            :placeholder="tt('Search issues')"
            :aria-label="tt('Search issues')"
            class="w-[180px] bg-transparent text-[12.5px] text-strong outline-none placeholder:text-muted"
          >
        </label>
        <div class="w-[130px] shrink-0">
          <UiSelect
            v-model="priority"
            :options="priorityOptions"
            :aria-label="tt('Priority')"
          />
        </div>
        <input
          v-model="label"
          :placeholder="tt('Label')"
          :aria-label="tt('Label')"
          class="w-[110px] border border-line bg-transparent px-2 py-1 text-[12.5px] text-strong outline-none focus:border-accent"
        >
        <label class="flex items-center gap-1.5 text-[12px] text-toned">
          <UiToggle
            v-model="state.mine"
            :label="tt('Assigned to me')"
          />
          {{ tt('Mine') }}
        </label>
        <div class="w-[150px] shrink-0">
          <UiSelect
            v-model="sort"
            :options="sortOptions"
            :aria-label="tt('Sort')"
          />
        </div>
        <span class="flex-1" />
        <form
          class="flex items-center gap-2"
          @submit.prevent="saveView"
        >
          <input
            v-model="viewName"
            :placeholder="tt('Save this view as')"
            :aria-label="tt('Name of the view')"
            class="w-[130px] border border-line bg-transparent px-2 py-1 text-[12.5px] text-strong outline-none focus:border-accent"
          >
          <UiButton
            size="sm"
            type="submit"
            :disabled="!viewName.trim()"
          >
            {{ tt('Save') }}
          </UiButton>
        </form>
      </div>
      <div
        v-if="state.mode === 'list' && views.length"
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
            type="button"
            class="text-muted hover:text-strong"
            :aria-label="tt('Remove {0}', [v.name])"
            @click="removeView(v)"
          >×</button>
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
      v-if="state.mode === 'board'"
      class="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2"
    >
      <p
        v-if="state.loaded && !board"
        class="m-0 text-[12.5px] text-muted"
      >
        {{ tt('This project has no board you can see yet. Add one above.') }}
      </p>
      <div
        v-for="s in board?.stages ?? []"
        :key="s.id"
        class="flex w-[280px] shrink-0 flex-col border bg-raised/40"
        :class="state.over === s.id ? 'border-accent' : 'border-line'"
        @dragover.prevent="state.over = s.id"
        @dragleave="state.over = state.over === s.id ? undefined : state.over"
        @drop.prevent="onDrop(s.id)"
      >
        <div class="flex flex-col gap-0.5 border-b border-line px-2.5 py-2">
          <h2 class="m-0 text-[12.5px] font-medium text-strong">
            {{ s.name }} <span class="text-muted">· {{ columns[s.id]?.length ?? 0 }}</span>
          </h2>
          <span
            v-for="i in s.inputs"
            :key="i.id"
            class="truncate text-[11px]"
            :class="i.lastError ? 'text-bad' : 'text-muted'"
            :title="i.lastError || i.query"
          >{{ i.lastError ? tt('Input failing: {0}', [i.lastError]) : tt('From {0}', [i.query]) }}</span>
          <span
            v-for="o in s.outputs"
            :key="o.id"
            class="truncate text-[11px] text-muted"
          >{{ tt('Sets {0}', [o.fields.map(f => `${f.name}: ${f.value}`).join(', ') || tt('a comment')]) }}</span>
        </div>
        <div class="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-1.5">
          <article
            v-for="c in columns[s.id]"
            :key="c.id"
            :draggable="board?.canEdit"
            class="relative flex cursor-pointer flex-col gap-1 border border-line bg-default p-2 hover:border-line-strong"
            :class="state.dragging?.id === c.id ? 'opacity-50' : ''"
            @dragstart="onDragStart($event, c)"
            @dragover.prevent
            @drop.prevent.stop="onDrop(s.id, c.id)"
          >
            <span class="flex items-center gap-1.5 text-[11px] text-muted">
              <button
                v-if="c.external?.url"
                type="button"
                class="relative z-10 hover:underline"
                @click="openExternal(c.external.url)"
              >{{ c.key }}</button>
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
                @click.stop="act(async () => { await issues.retryOutput(c.id); await loadBoard() })"
              >{{ tt('Retry') }}</button>
            </span>
          </article>
        </div>
        <form
          v-if="board?.canEdit"
          class="border-t border-line p-1.5"
          @submit.prevent="addCard(s.id)"
        >
          <input
            v-model="newTitle[s.id]"
            :placeholder="tt('Add an issue')"
            :aria-label="tt('Add an issue to {0}', [s.name])"
            class="w-full bg-transparent px-1 py-0.5 text-[12.5px] text-strong outline-none placeholder:text-muted"
          >
        </form>
      </div>
    </div>

    <div
      v-else
      class="min-h-0 flex-1 overflow-y-auto pb-2"
    >
      <p
        v-if="!list.length"
        class="m-0 text-[12.5px] text-muted"
      >
        {{ tt('Nothing matches.') }}
      </p>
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
      @changed="act(loadBoard)"
    />
  </PageShell>
</template>
