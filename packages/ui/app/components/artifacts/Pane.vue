<script setup lang="ts">
import type { PaneName } from '~/composables/usePanes'
import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'
// Artifact pane: what this session published, without leaving it. One opens in the same viewer as the Artifacts screen.
import { usePanes } from '~/composables/usePanes'
import { ArtifactFilter, ARTIFACT_VIEW, errorText, timeAgo, type Artifact } from '~/lib/library/types'
import type { SessionState } from '~/lib/session/types'

const props = defineProps<{ pane?: PaneName, session: SessionState, menu: string }>()

const { closePane } = usePanes()
const connection = useConnectionStore()
const library = useLibraryStore()
const items = ref<Artifact[]>([])
const selected = ref('')
const loaded = ref(false)
const error = ref('')

let request = 0
async function load() {
  const id = ++request
  if (!connection.version) return
  try {
    const next = await library.listArtifacts({ filter: ArtifactFilter.MINE, sessionId: props.session.meta.id })
    if (id !== request) return
    items.value = next
    error.value = ''
    if (items.value.length === 1 && !selected.value) selected.value = items.value[0]!.id
  } catch (e) {
    if (id === request) error.value = errorText(e)
  } finally {
    if (id === request) loaded.value = true
  }
}
watch([() => props.session.meta.id, () => connection.version], () => {
  items.value = []
  loaded.value = false
  selected.value = ''
  void load()
}, { immediate: true })
</script>

<template>
  <ArtifactsViewer
    v-if="selected"
    :id="selected"
    @close="selected = ''"
    @changed="load"
    @deleted="selected = ''; load()"
  />
  <section
    v-else
    :aria-label="tt('Artifacts of this session')"
    class="flex h-full flex-col overflow-hidden bg-default"
  >
    <div class="flex h-[44px] shrink-0 items-center gap-[2px] border-b border-line pr-1.5 pl-3.5">
      <span class="min-w-0 flex-1 truncate font-display text-[13px] text-strong">{{ tt('Artifacts') }}</span>
      <PaneFullButton
        v-if="pane"
        :pane="pane"
        :session-id="session.meta.id"
      />
      <UiIconButton
        :size="30"
        icon="close"
        :label="tt('Close')"
        @click="closePane('artifact')"
      />
    </div>
    <p
      v-if="error"
      role="alert"
      class="m-0 px-3.5 py-2 text-[12px] text-bad"
    >
      {{ error }}
    </p>
    <p
      v-else-if="loaded && !items.length"
      class="m-0 px-3.5 py-3 text-[12.5px] text-muted"
    >
      {{ tt('This session has published nothing yet.') }}
    </p>
    <div class="min-h-0 flex-1 overflow-y-auto">
      <button
        v-for="a in items"
        :key="a.id"
        type="button"
        class="flex w-full items-center gap-2.5 border-b border-line px-3.5 py-2 text-left hover:bg-hover"
        @click="selected = a.id"
      >
        <span
          class="flex size-7 shrink-0 items-center justify-center"
          :style="{ background: ARTIFACT_VIEW[a.kind].tint, color: ARTIFACT_VIEW[a.kind].color }"
        >
          <UiIcon :name="ARTIFACT_VIEW[a.kind].icon" />
        </span>
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-[13px] text-strong">{{ a.title }}</span>
          <span class="text-[11.5px] text-muted">{{ timeAgo(a.updatedAt) }}</span>
        </span>
      </button>
    </div>
  </section>
</template>
