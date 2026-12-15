<script setup lang="ts">
import type { PanelControls } from '~~/modules/ui/types'
import { useCopyText } from '~/composables/platform/useCopyText'
import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'
// One artifact: its title, versions, sharing, and the file itself. A page runs in a frame sandboxed with scripts only, so
// it has an opaque origin and no way to the app; the address's answer says the same, so a link pasted elsewhere is as
// safe as the frame. A PDF needs the browser's viewer, which a sandboxed answer turns away, so it comes through a blob.
import { ArtifactKind, ArtifactVisibility, ARTIFACT_VIEW, errorText, formatSize, timeAgo, type Artifact, type ArtifactVersion } from '~/lib/library/types'
import { saveFile } from '~/lib/download'

const props = defineProps<{ id: string, controls?: PanelControls }>()
const emit = defineEmits<{ close: [], changed: [], deleted: [] }>()

const connection = useConnectionStore()
const library = useLibraryStore()
const toast = useToast()
const copyText = useCopyText({ color: 'neutral' })
let request = 0
// Version reads change more often than the artifact that owns a rename or access change.
let selection = 0

const artifact = ref<Artifact | null>(null)
const versions = ref<ArtifactVersion[]>([])
const version = ref(0)
const text = ref('')
const url = ref('')
const blobUrl = ref('')
const error = ref('')
const confirming = ref(false)
const renaming = ref(false)
const draftTitle = ref('')

const kind = computed(() => artifact.value?.kind ?? ArtifactKind.UNSPECIFIED)
const view = computed(() => ARTIFACT_VIEW[kind.value])
const versionOptions = computed(() => versions.value.map(v => ({ value: String(v.number), label: tt('Version {0}', [v.number]), hint: timeAgo(v.createdAt) })))
const ACCESS_OPTIONS = computed(() => [
  { value: String(ArtifactVisibility.PRIVATE), label: tt('Private'), hint: tt('Only you') },
  { value: String(ArtifactVisibility.SHARED), label: tt('Organisation'), hint: tt('Everyone on this server, signed in') },
  { value: String(ArtifactVisibility.PUBLIC), label: tt('Public'), hint: tt('Anyone the link reaches') }
])
const access = computed({
  get: () => String(artifact.value?.visibility ?? ArtifactVisibility.PRIVATE),
  set: v => setAccess(Number(v) as ArtifactVisibility)
})

function clearBlob() {
  if (blobUrl.value) URL.revokeObjectURL(blobUrl.value)
  blobUrl.value = ''
}
onBeforeUnmount(() => {
  selection++
  request++
  clearBlob()
})

async function load() {
  const id = ++request
  if (!connection.version) return
  error.value = ''
  clearBlob()
  url.value = ''
  try {
    const res = await library.getArtifact(props.id, version.value)
    if (id !== request) return
    artifact.value = res.artifact ?? null
    versions.value = res.versions
    text.value = res.text
    const k = artifact.value?.kind
    if (k === ArtifactKind.PAGE || k === ArtifactKind.IMAGE || k === ArtifactKind.PDF) {
      const href = await library.artifactUrl(props.id, { version: version.value })
      if (id !== request) return
      url.value = href
      if (!url.value) error.value = 'Artifacts live on the server, and this client is not connected to one.'
    }
    if (k === ArtifactKind.PDF && url.value) {
      const bytes = await library.readFile(url.value)
      if (id !== request) return
      blobUrl.value = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
    }
  } catch (e) {
    if (id === request) error.value = errorText(e)
  }
}
watch([() => props.id, () => connection.version], () => {
  selection++
  confirming.value = false
  renaming.value = false
  clearBlob()
  version.value = 0
  artifact.value = null
  load()
}, { immediate: true })

const shownVersion = computed({
  get: () => String(version.value || artifact.value?.current?.number || ''),
  set: (v) => {
    version.value = Number(v) === artifact.value?.current?.number ? 0 : Number(v)
    load()
  }
})

async function act<T>(operation: () => Promise<T>, accept?: (result: T) => void) {
  const owner = selection
  const version = connection.version
  const current = () => owner === selection && version === connection.version
  error.value = ''
  try {
    const result = await operation()
    if (current()) accept?.(result)
  } catch (e) {
    if (current()) error.value = errorText(e)
  }
}

function setAccess(visibility: ArtifactVisibility, indexable = artifact.value?.indexable ?? false) {
  return act(() => library.setArtifactAccess(props.id, visibility, indexable), (updated) => {
    artifact.value = updated
    emit('changed')
  })
}
const toggleIndexable = (on: boolean) => setAccess(ArtifactVisibility.PUBLIC, on)
async function copyShareLink() {
  const url = artifact.value?.shareUrl
  if (url) await copyText(url, tt('Link copied'))
}

function startRename() {
  draftTitle.value = artifact.value?.title ?? ''
  renaming.value = true
}
const saveTitle = () => act(() => library.renameArtifact(props.id, draftTitle.value), (updated) => {
  artifact.value = updated
  renaming.value = false
  emit('changed')
})

const download = () => act(async () => {
  const name = artifact.value?.current?.ref?.name || artifact.value?.title || 'artifact'
  await saveFile(name, async () => {
    const href = await library.artifactUrl(props.id, { version: version.value })
    if (!href) throw new Error('Artifacts live on the server, and this client is not connected to one.')
    return new Uint8Array(await library.readFile(href))
  }, toast)
})

function remove() {
  if (!confirming.value) {
    error.value = ''
    confirming.value = true
    return
  }
  return act(() => library.deleteArtifact(props.id), () => emit('deleted'))
}
</script>

<template>
  <UiPanel
    :label="tt('Artifact')"
    :controls="controls"
    wrap-actions
  >
    <template #title>
      <UiIconButton
        :size="30"
        icon="arrow-left"
        :label="tt('Back')"
        @click="emit('close')"
      />
      <span
        v-if="artifact"
        class="flex size-6 shrink-0 items-center justify-center"
        :style="{ background: view.tint, color: view.color }"
      >
        <UiIcon
          :name="view.icon"
          :size="14"
        />
      </span>
      <form
        v-if="renaming"
        class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
        @submit.prevent="saveTitle"
      >
        <UiInput
          v-model="draftTitle"
          :aria-label="tt('Title')"
          class="min-w-0 grow basis-24"
        />
        <UiButton
          size="sm"
          variant="primary"
          type="submit"
        >
          {{ tt('Save') }}
        </UiButton>
        <UiButton
          size="sm"
          variant="ghost"
          @click="renaming = false"
        >
          {{ tt('Cancel') }}
        </UiButton>
      </form>
      <span
        v-else
        class="min-w-0 flex-1 truncate font-display text-[13.5px] text-strong"
      >
        {{ artifact?.title ?? tt('Artifact') }}
        <span
          v-if="artifact && !artifact.mine"
          class="ml-1 text-[11.5px] text-muted"
        >{{ tt('by {0}', [artifact.ownerName || 'someone else']) }}</span>
      </span>
    </template>
    <template #actions>
      <UiSelect
        v-if="versions.length > 1"
        v-model="shownVersion"
        class="w-[150px]"
        :options="versionOptions"
        :aria-label="tt('Version')"
      />
      <template v-if="artifact?.mine && !renaming">
        <UiButton
          size="sm"
          @click="startRename"
        >
          {{ tt('Rename') }}
        </UiButton>
        <UiSelect
          v-model="access"
          class="w-[150px]"
          :options="ACCESS_OPTIONS"
          :aria-label="tt('Who can open it')"
        />
        <label
          v-if="artifact.visibility === ArtifactVisibility.PUBLIC"
          class="flex items-center gap-1.5 text-[12px] text-toned"
        >
          <UiToggle
            :model-value="artifact.indexable"
            :label="tt('Let search engines index the public page')"
            @update:model-value="toggleIndexable"
          />
          {{ tt('Indexed') }}
        </label>
        <UiButton
          size="sm"
          @click="copyShareLink"
        >
          {{ tt('Copy link') }}
        </UiButton>
      </template>
      <UiButton
        v-if="artifact"
        size="sm"
        @click="download"
      >
        {{ tt('Download') }}
      </UiButton>
      <UiButton
        v-if="artifact?.mine"
        size="sm"
        tone="danger"
        @click="remove"
      >
        {{ confirming ? tt('Delete for good') : tt('Delete') }}
      </UiButton>
    </template>

    <UiNotice
      v-if="error"
      variant="error"
      appearance="bar"
    >
      {{ error }}
    </UiNotice>

    <div
      v-if="!artifact"
      class="flex flex-1 items-center justify-center text-[12.5px] text-muted"
    >
      {{ error ? '' : tt('Loading') }}
    </div>
    <iframe
      v-else-if="kind === ArtifactKind.PAGE && url"
      :key="url"
      :src="url"
      :title="artifact.title"
      sandbox="allow-scripts"
      referrerpolicy="no-referrer"
      class="min-h-0 w-full flex-1 border-0 bg-white"
    />
    <div
      v-else-if="kind === ArtifactKind.IMAGE && url"
      class="flex min-h-0 flex-1 items-start justify-center overflow-auto p-4"
    >
      <img
        :src="url"
        :alt="artifact.title"
        class="max-w-full"
      >
    </div>
    <iframe
      v-else-if="kind === ArtifactKind.PDF && blobUrl"
      :src="blobUrl"
      :title="artifact.title"
      class="min-h-0 w-full flex-1 border-0"
    />
    <div
      v-else-if="kind === ArtifactKind.MARKDOWN && text"
      class="min-h-0 flex-1 overflow-auto px-6 py-4"
    >
      <MarkdownBlock :text="text" />
    </div>
    <pre
      v-else-if="kind === ArtifactKind.TEXT && text"
      class="m-0 min-h-0 flex-1 overflow-auto p-4 font-mono text-[12px] text-toned"
    >{{ text }}</pre>
    <div
      v-else
      class="flex flex-1 flex-col items-center justify-center gap-2 text-[12.5px] text-muted"
    >
      <span>{{ artifact.current?.ref?.name }} · {{ formatSize(artifact.current?.ref?.size ?? 0n) }}</span>
      <span>{{ tt('This file is not shown here. Download it to open it.') }}</span>
    </div>
  </UiPanel>
</template>
