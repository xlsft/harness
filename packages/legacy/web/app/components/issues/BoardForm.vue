<script setup lang="ts">
import { useTrackerChoices } from '~/composables/issues/useTrackerChoices'
import { useIssuesStore } from '~/stores/issues.store'
import { errorText } from '~/lib/library/types'
import { BoardScope, stagesToInit, type Board, type Project, type StageInit } from '~/lib/issues/types'

const props = defineProps<{ board: Board, project?: Project }>()
const emit = defineEmits<{ close: [], changed: [] }>()

const issues = useIssuesStore()
const error = ref<string>()

const occupied = computed<Set<string>>(() => new Set(issues.cards.filter(card => card.boardId === props.board.id).map(card => card.stageId)))
const name = ref<string>(props.board.name)
const stages = ref<StageInit[]>(stagesToInit(props.board.stages))
const trackers = useTrackerChoices(props.board.scope)
const { connections, load } = trackers
const fieldProject = ref<string>(props.project?.externalKey ?? '')

// New stages and bindings have no persisted ID. Keep their editor identity outside the payload.
const keys = new WeakMap<object, number>()
let sequence = 0
function rowKey(row: object) {
  if (!keys.has(row)) keys.set(row, ++sequence)
  return keys.get(row)!
}

function addStage() {
  stages.value.push({ name: '', inputs: [], outputs: [] })
}

function moveStage(i: number, by: number) {
  const list = [...stages.value]
  const [s] = list.splice(i, 1)
  list.splice(i + by, 0, s!)
  stages.value = list
}

function addInput(s: StageInit) {
  const connection = trackers.reference()
  if (connection) (s.inputs ??= []).push({ connection, query: '', intervalSeconds: 300 })
}

function addOutput(s: StageInit) {
  const connection = trackers.reference()
  if (connection) (s.outputs ??= []).push({ connection, fields: [{ name: '', value: '' }], comment: '' })
}

async function save() {
  await issues.updateBoard(props.board.id, name.value.trim(), stages.value)
  emit('changed')
}

async function remove() {
  await issues.deleteBoard({ id: props.board.id })
  emit('changed')
}

try {
  await load()
} catch (cause) {
  error.value = errorText(cause)
}
</script>

<template>
  <IssuesEditor
    v-model:error="error"
    class="max-h-[60svh] overflow-y-auto"
    :save="save"
    :remove="remove"
    :target="board.name || board.id"
    @close="emit('close')"
  >
    <div class="flex flex-wrap items-center gap-2 text-[12.5px] text-toned">
      <UiInput
        v-model="name"
        :aria-label="tt('Name of the board')"
        class="w-60"
      />
      <span class="text-muted">{{ board.scope === BoardScope.PERSONAL ? tt('Yours alone: your local connections or global ones.') : tt('Shared with the project: global connections only.') }}</span>
    </div>
    <div
      v-for="(s, i) in stages"
      :key="rowKey(s)"
      class="flex flex-col gap-1.5 border border-line p-2.5"
    >
      <div class="flex items-center gap-2">
        <UiInput
          v-model="s.name"
          :placeholder="tt('Name of the stage')"
          :aria-label="tt('Name of the stage')"
          class="min-w-0 flex-1"
        />
        <UiButton
          size="sm"
          variant="ghost"
          :disabled="i === 0"
          :aria-label="tt('Move {0} earlier', [s.name])"
          @click="moveStage(i, -1)"
        >
          ←
        </UiButton>
        <UiButton
          size="sm"
          variant="ghost"
          :disabled="i === stages.length - 1"
          :aria-label="tt('Move {0} later', [s.name])"
          @click="moveStage(i, 1)"
        >
          →
        </UiButton>
        <span :title="s.id && occupied.has(s.id) ? tt('Move all issues out of this stage before removing it.') : undefined">
          <UiButton
            size="sm"
            variant="ghost"
            :disabled="stages.length === 1 || !!s.id && occupied.has(s.id)"
            :aria-label="tt('Remove {0}', [s.name])"
            @click="stages.splice(i, 1)"
          >
            {{ tt('Remove') }}
          </UiButton>
        </span>
      </div>

      <IssuesTrackerBinding
        v-for="(input, n) in s.inputs"
        :key="rowKey(input)"
        v-model="s.inputs![n]!"
        :trackers="trackers"
        @remove="s.inputs!.splice(n, 1)"
      />
      <IssuesTrackerBinding
        v-for="(output, n) in s.outputs"
        :key="rowKey(output)"
        v-model="s.outputs![n]!"
        v-model:project="fieldProject"
        :trackers="trackers"
        @remove="s.outputs!.splice(n, 1)"
      />

      <div
        v-if="connections.length"
        class="flex gap-2"
      >
        <UiButton
          size="sm"
          variant="ghost"
          @click="addInput(s)"
        >
          {{ tt('Add an input') }}
        </UiButton>
        <UiButton
          size="sm"
          variant="ghost"
          @click="addOutput(s)"
        >
          {{ tt('Add an output') }}
        </UiButton>
      </div>
    </div>
    <UiEmpty
      v-if="!connections.length"
      :title="tt('No connection to use yet: add one in Settings, Trackers. Stages work without one.')"
    />
    <template #leading>
      <UiButton
        size="sm"
        @click="addStage"
      >
        {{ tt('Add a stage') }}
      </UiButton>
      <span class="flex-1" />
    </template>
  </IssuesEditor>
</template>
