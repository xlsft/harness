<script setup lang="ts">
import { useSessionStore } from '~/stores/session.store'
import { useProjectFolders } from '~/composables/issues/useProjectFolders'
import { useTrackerChoices } from '~/composables/issues/useTrackerChoices'
import { useIssuesStore } from '~/stores/issues.store'
import { errorText } from '~/lib/library/types'
import { BoardScope, LEVELS, ProjectLevel, ProjectScope, ProjectShareSubject, type Project, type ProviderProject, type ShareInit } from '~/lib/issues/types'

const serverOnly = computed(() => useSessionStore().transport?.serverOnly)

const props = defineProps<{ project?: Project, compact?: boolean, seed?: string, refresh?: () => Promise<void> }>()
const emit = defineEmits<{ close: [], changed: [], created: [id: string] }>()

const issues = useIssuesStore()
const state = ref<{
  error?: string
  saved?: string
  isAdmin?: boolean
}>({})

const form = ref<{ ticker: string, name: string, description: string, logo: string, color: string, global: boolean, connection: string, key: string }>({
  ticker: props.project?.local?.ticker ?? '',
  name: props.project?.local?.name ?? props.seed?.split('/').at(-1) ?? '',
  description: props.project?.local?.description ?? '',
  logo: props.project?.local?.logo ?? '',
  color: props.project?.local?.color ?? '',
  global: false,
  connection: '',
  key: ''
})

const { reference, options: connectionOptions, load: loadConnections } = useTrackerChoices('project')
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

let created: Project | undefined
let boardCreated = false
const canManage = computed(() => !props.project || props.project.level === ProjectLevel.MANAGE)

watch(() => form.value.connection, async (id, _, cleanup) => {
  providerProjects.value = []
  form.value.key = ''
  state.value.error = undefined
  const connection = reference(id)
  if (!connection) return
  let current = true
  cleanup(() => {
    current = false
  })
  try {
    const projects = await issues.listProviderProjects(connection)
    if (current) providerProjects.value = projects
  } catch (cause) {
    if (current) state.value.error = errorText(cause)
  }
}, { flush: 'sync' })

async function save() {
  state.value.error = undefined
  state.value.saved = undefined
  const metadata = { ticker: form.value.ticker.trim().toUpperCase(), name: form.value.name.trim(), description: form.value.description, logo: form.value.logo.trim(), color: form.value.color.trim() }
  const persist = await prepare(props.project?.id ?? created?.id)
  if (props.compact && !props.project && !created) {
    if (!metadata.name || !folders.value.length) throw new Error(tt('Enter a project name and add a folder.'))
    const used = new Set((await issues.listProjects()).map(item => item.metadata?.ticker))
    const base = metadata.name.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6)
    const prefix = base.length >= 2 ? base : 'PR'
    metadata.ticker = prefix
    for (let i = 2; used.has(metadata.ticker); i++) metadata.ticker = prefix + i
  }
  checkConnection()
  if (props.project) {
    if (!props.compact && canManage.value) {
      await issues.updateProject(props.project.id, metadata)
      await issues.setShares(props.project.id, shares.value)
    }
    await persist(props.project.id)
    await props.refresh?.()
    state.value.saved = tt('Saved')
    emit('changed')
  } else {
    const ref = reference(form.value.connection)
    created ??= await issues.createProject({ scope: form.value.global ? ProjectScope.GLOBAL : ProjectScope.PERSONAL, metadata, connection: ref, externalKey: ref ? form.value.key : '', provider: ref ? picked.value?.metadata : undefined })
    checkConnection()
    if (!boardCreated) await issues.createBoard({ projectId: created.id, scope: form.value.global ? BoardScope.SHARED : BoardScope.PERSONAL, name: tt('Board') })
    boardCreated = true
    await persist(created.id)
    await props.refresh?.()
    emit('created', created.id)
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
  await issues.deleteProject({ id: props.project!.id })
  emit('changed')
  emit('close')
}

const keyOptions = computed(() => providerProjects.value.map(p => ({ value: p.key, label: `${p.key} · ${p.metadata?.name}` })))

let initial: string[] = []
try {
  if (props.project) {
    const { id } = props.project
    const links = await issues.listFolderLinks()
    initial = links.filter(link => link.projectId === id).map(link => link.folder)
  } else if (!props.compact) {
    state.value.isAdmin = await issues.isAdmin()
    await loadConnections()
  }
} catch (cause) {
  state.value.error = errorText(cause)
}
const { folders, prepare, checkConnection } = useProjectFolders(initial)
if (!props.project && props.seed) folders.value.push(props.seed)
</script>

<template>
  <IssuesEditor
    v-model:error="state.error"
    :save="save"
    :dialog="compact"
    :target="project?.metadata?.name || project?.externalKey || project?.id"
    :remove="!compact && project && canManage ? remove : undefined"
    :submit-label="project ? tt('Save') : compact ? tt('Create project') : tt('Create')"
    @close="emit('close')"
  >
    <label
      v-if="compact"
      class="dialog-field"
    >
      {{ tt('Project name') }}
      <UiInput
        v-model="form.name"
        size="md"
        :aria-label="tt('Project name')"
        :readonly="!!project || !!created"
        class="w-full"
      />
    </label>
    <template v-else>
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
        <UiInput
          v-model="form.ticker"
          :placeholder="defaults?.ticker || tt('Ticker, such as ABC')"
          :aria-label="tt('Ticker')"
          :readonly="!canManage"
          class="w-32"
        />
        <UiInput
          v-model="form.name"
          :placeholder="defaults?.name || tt('Name')"
          :aria-label="tt('Name')"
          :readonly="!canManage"
          class="min-w-45 flex-1"
        />
        <UiInput
          v-model="form.logo"
          :placeholder="defaults?.logo || tt('Logo: an image URL or an emoji')"
          :aria-label="tt('Logo')"
          :readonly="!canManage"
          class="w-45"
        />
        <UiInput
          v-model="form.color"
          :placeholder="tt('Color, #rrggbb')"
          :aria-label="tt('Color')"
          :readonly="!canManage"
          class="w-28"
        />
      </div>
      <UiTextarea
        v-model="form.description"
        :placeholder="defaults?.description || tt('Description')"
        :aria-label="tt('Description')"
        :readonly="!canManage"
        rows="2"
        variant="plain"
      />
      <p
        v-if="defaults?.name"
        class="m-0 text-[11.5px] text-muted"
      >
        {{ tt('What you leave empty comes from the provider.') }}
      </p>
    </template>
    <IssuesSourceFolders
      v-if="!serverOnly"
      v-model="folders"
    />
    <template v-if="project && !compact">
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
          <UiInput
            v-if="Number(newShare.subject) !== ProjectShareSubject.EVERYONE"
            v-model="newShare.subjectId"
            :placeholder="Number(newShare.subject) === ProjectShareSubject.ROLE ? 'admin, user' : Number(newShare.subject) === ProjectShareSubject.GROUP ? tt('Name of the group') : tt('Email')"
            :aria-label="tt('Who')"
            class="w-45"
          />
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

    <template #status>
      <span class="flex-1 text-[12px] text-muted">{{ state.saved }}</span>
    </template>
  </IssuesEditor>
</template>
