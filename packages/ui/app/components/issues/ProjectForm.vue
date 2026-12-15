<script setup lang="ts">
import { useIssuesStore } from '~/stores/issues.store'
import { errorText } from '~/lib/library/types'
import { BoardScope, LEVELS, ProjectLevel, ProjectScope, ProjectShareSubject, TrackerConnectionScope, type Project, type ProviderProject, type ShareInit, type TrackerConnection } from '~/lib/issues/types'

const props = defineProps<{ project?: Project }>()
const emit = defineEmits<{ close: [], changed: [], created: [id: string] }>()

const issues = useIssuesStore()
const state = ref<{
  error?: string
  confirming?: boolean
  saving?: boolean
  saved?: string
  isAdmin?: boolean
}>({})

const form = ref<{ ticker: string, name: string, description: string, logo: string, color: string, global: boolean, connection: string, key: string }>({
  ticker: props.project?.local?.ticker ?? '',
  name: props.project?.local?.name ?? '',
  description: props.project?.local?.description ?? '',
  logo: props.project?.local?.logo ?? '',
  color: props.project?.local?.color ?? '',
  global: false,
  connection: '',
  key: ''
})

const connections = ref<TrackerConnection[]>([])
const providerProjects = ref<ProviderProject[]>([])
const picked = computed(() => providerProjects.value.find(p => p.key === form.value.key))
const defaults = computed(() => props.project?.provider ?? picked.value?.metadata)

const shares = ref<ShareInit[]>((props.project?.shares ?? []).map(s => ({ subject: s.subject, subjectId: s.subjectId, level: s.level })))
const shareName = (s: ShareInit) => props.project?.shares.find(x => x.subject === s.subject && x.subjectId === s.subjectId)?.subjectName ?? s.subjectId
const newShare = ref<{ subject: string, subjectId: string, level: string }>({ subject: String(ProjectShareSubject.USER), subjectId: '', level: String(ProjectLevel.VIEW) })
const SUBJECTS = [
  { value: String(ProjectShareSubject.USER), label: tt('User') },
  { value: String(ProjectShareSubject.GROUP), label: tt('Group') },
  { value: String(ProjectShareSubject.ROLE), label: tt('Role') },
  { value: String(ProjectShareSubject.EVERYONE), label: tt('Everyone') }
]
const levelOptions = LEVELS.map(l => ({ value: String(l.value), label: l.label }))
const subjectLabel = (s: ShareInit) => SUBJECTS.find(x => Number(x.value) === s.subject)?.label ?? ''

const folder = ref<string>('')
const linkedFolder = ref<string>('')
const canManage = computed(() => !props.project || props.project.level === ProjectLevel.MANAGE)

async function load() {
  try {
    state.value.isAdmin = await issues.isAdmin()
    connections.value = (await issues.listConnections()).connections.filter(c => c.enabled)
    if (props.project) {
      linkedFolder.value = (await issues.listFolderLinks()).find(l => l.projectId === props.project!.id)?.folder ?? ''
      folder.value = linkedFolder.value
    }
  } catch (e) {
    state.value.error = errorText(e)
  }
}

const refOf = (id: string) => {
  const c = connections.value.find(x => x.id === id)
  return c ? { scope: c.scope, id: c.id } : undefined
}

let request = 0
watch(() => form.value.connection, async (id) => {
  const current = ++request
  providerProjects.value = []
  form.value.key = ''
  const ref = refOf(id)
  if (!ref) return
  try {
    const projects = await issues.listProviderProjects(ref)
    if (current === request) providerProjects.value = projects
  } catch (e) {
    if (current === request) state.value.error = errorText(e)
  }
})

async function save() {
  if (state.value.saving) return
  state.value.error = undefined
  state.value.saved = undefined
  state.value.saving = true
  try {
    const metadata = { ticker: form.value.ticker.trim().toUpperCase(), name: form.value.name.trim(), description: form.value.description, logo: form.value.logo.trim(), color: form.value.color.trim() }
    if (props.project) {
      await issues.updateProject(props.project.id, metadata)
      await issues.setShares(props.project.id, shares.value)
      const next = folder.value.trim()
      if (linkedFolder.value && linkedFolder.value !== next) await issues.setFolderLink(linkedFolder.value, '')
      if (next) await issues.setFolderLink(next, props.project.id)
      linkedFolder.value = next
      state.value.saved = tt('Saved')
      emit('changed')
    } else {
      const ref = refOf(form.value.connection)
      const p = await issues.createProject({ scope: form.value.global ? ProjectScope.GLOBAL : ProjectScope.PERSONAL, metadata, connection: ref, externalKey: ref ? form.value.key : '', provider: ref ? picked.value?.metadata : undefined })
      await issues.createBoard({ projectId: p.id, scope: form.value.global ? BoardScope.SHARED : BoardScope.PERSONAL, name: tt('Board') })
      emit('created', p.id)
    }
  } catch (e) {
    state.value.error = errorText(e)
  } finally {
    state.value.saving = undefined
  }
}

function addShare() {
  const subject = Number(newShare.value.subject) as ProjectShareSubject
  const subjectId = subject === ProjectShareSubject.EVERYONE ? '' : newShare.value.subjectId.trim()
  if (subject !== ProjectShareSubject.EVERYONE && !subjectId) return
  shares.value = [...shares.value.filter(s => !(s.subject === subject && s.subjectId === subjectId)), { subject, subjectId, level: Number(newShare.value.level) as ProjectLevel }]
  newShare.value.subjectId = ''
}

async function remove() {
  if (state.value.saving) return
  if (!state.value.confirming) {
    state.value.confirming = true
    return
  }
  state.value.saving = true
  try {
    await issues.deleteProject(props.project!.id)
    emit('changed')
    emit('close')
  } catch (e) {
    state.value.error = errorText(e)
  } finally {
    state.value.saving = undefined
  }
}

const connectionOptions = computed(() => [{ value: '', label: tt('Internal') }, ...connections.value.map(c => ({ value: c.id, label: c.scope === TrackerConnectionScope.DEVICE ? tt('{0} (this device)', [c.name]) : c.name }))])
const keyOptions = computed(() => providerProjects.value.map(p => ({ value: p.key, label: `${p.key} · ${p.metadata?.name}` })))
const inputClass = 'border border-line bg-transparent px-2 py-1 text-[12.5px] text-strong outline-none focus:border-accent'
await load()
</script>

<template>
  <form
    class="flex flex-col gap-2.5 border border-line p-3.5"
    @submit.prevent="save"
  >
    <p
      v-if="state.error"
      role="alert"
      class="m-0 text-[12.5px] text-bad"
    >
      {{ state.error }}
    </p>
    <div
      v-if="!project"
      class="flex flex-wrap items-center gap-2 text-[12.5px] text-toned"
    >
      <span>{{ tt('Issues from') }}</span>
      <div class="w-[200px] shrink-0">
        <UiSelect
          v-model="form.connection"
          :options="connectionOptions"
          :aria-label="tt('Issues from')"
        />
      </div>
      <div
        v-if="form.connection"
        class="w-[220px] shrink-0"
      >
        <UiSelect
          v-model="form.key"
          :options="keyOptions"
          :aria-label="tt('The provider\'s project')"
        />
      </div>
      <label
        v-if="state.isAdmin"
        class="flex items-center gap-1.5"
      >
        <UiToggle
          v-model="form.global"
          :label="tt('Global project')"
        />
        {{ tt('Global') }}
      </label>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <input
        v-model="form.ticker"
        :placeholder="defaults?.ticker || tt('Ticker, such as ABC')"
        :aria-label="tt('Ticker')"
        :readonly="!canManage"
        :class="[inputClass, 'w-[130px]']"
      >
      <input
        v-model="form.name"
        :placeholder="defaults?.name || tt('Name')"
        :aria-label="tt('Name')"
        :readonly="!canManage"
        :class="[inputClass, 'min-w-[180px] flex-1']"
      >
      <input
        v-model="form.logo"
        :placeholder="defaults?.logo || tt('Logo: an image URL or an emoji')"
        :aria-label="tt('Logo')"
        :readonly="!canManage"
        :class="[inputClass, 'w-[180px]']"
      >
      <input
        v-model="form.color"
        :placeholder="tt('Color, #rrggbb')"
        :aria-label="tt('Color')"
        :readonly="!canManage"
        :class="[inputClass, 'w-[110px]']"
      >
    </div>
    <textarea
      v-model="form.description"
      :placeholder="defaults?.description || tt('Description')"
      :aria-label="tt('Description')"
      :readonly="!canManage"
      rows="2"
      class="resize-y border border-line bg-transparent p-2 text-[12.5px] text-strong outline-none focus:border-accent"
    />
    <p
      v-if="defaults?.name"
      class="m-0 text-[11.5px] text-muted"
    >
      {{ tt('What you leave empty comes from the provider.') }}
    </p>

    <template v-if="project">
      <label class="flex flex-wrap items-center gap-2 text-[12.5px] text-toned">
        {{ tt('Folder on this device') }}
        <input
          v-model="folder"
          :placeholder="tt('/path/to/the/repository')"
          :class="[inputClass, 'min-w-[240px] flex-1 font-mono']"
        >
      </label>
      <p class="m-0 text-[11.5px] text-muted">
        {{ tt('Sessions opened in this folder know their project, and an issue\'s session starts here. The link stays on this device.') }}
      </p>

      <template v-if="canManage">
        <h3 class="m-0 text-[12px] font-medium text-muted">
          {{ tt('Shared with') }}
        </h3>
        <p
          v-if="!shares.length"
          class="m-0 text-[12px] text-muted"
        >
          {{ project.scope === ProjectScope.PERSONAL ? tt('Only you.') : tt('Only admins.') }}
        </p>
        <div
          v-for="s in shares"
          :key="`${s.subject}:${s.subjectId}`"
          class="flex items-center gap-2 text-[12.5px] text-toned"
        >
          <span class="w-[80px] text-muted">{{ subjectLabel(s) }}</span>
          <span class="min-w-0 flex-1 truncate">{{ shareName(s) }}</span>
          <div class="w-[120px] shrink-0">
            <UiSelect
              :model-value="String(s.level)"
              :options="levelOptions"
              :aria-label="tt('Level')"
              @update:model-value="s.level = Number($event)"
            />
          </div>
          <button
            type="button"
            class="text-muted hover:text-strong"
            :aria-label="tt('Stop sharing with {0}', [shareName(s)])"
            @click="shares = shares.filter(x => x !== s)"
          >
            ×
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="w-[110px] shrink-0">
            <UiSelect
              v-model="newShare.subject"
              :options="SUBJECTS"
              :aria-label="tt('Share with')"
            />
          </div>
          <input
            v-if="Number(newShare.subject) !== ProjectShareSubject.EVERYONE"
            v-model="newShare.subjectId"
            :placeholder="Number(newShare.subject) === ProjectShareSubject.ROLE ? 'admin, user' : Number(newShare.subject) === ProjectShareSubject.GROUP ? tt('Name of the group') : tt('Email')"
            :aria-label="tt('Who')"
            :class="[inputClass, 'w-[180px]']"
          >
          <div class="w-[120px] shrink-0">
            <UiSelect
              v-model="newShare.level"
              :options="levelOptions"
              :aria-label="tt('Level')"
            />
          </div>
          <UiButton
            size="sm"
            @click="addShare"
          >
            {{ tt('Add') }}
          </UiButton>
        </div>
        <p class="m-0 text-[11.5px] text-muted">
          {{ tt('Sharing covers the project\'s shared boards. Issues on a personal board stay yours.') }}
        </p>
      </template>
    </template>

    <div class="flex items-center gap-2">
      <UiButton
        size="md"
        variant="primary"
        type="submit"
        :disabled="state.saving"
      >
        {{ project ? tt('Save') : tt('Create') }}
      </UiButton>
      <UiButton
        size="md"
        variant="ghost"
        @click="emit('close')"
      >
        {{ tt('Close') }}
      </UiButton>
      <span class="text-[12px] text-muted">{{ state.saved }}</span>
      <span class="flex-1" />
      <UiButton
        v-if="project && canManage"
        size="md"
        tone="danger"
        :disabled="state.saving"
        @click="remove"
      >
        {{ state.confirming ? tt('Delete with all its issues') : tt('Delete') }}
      </UiButton>
    </div>
  </form>
</template>
