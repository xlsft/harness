<script setup lang="ts">
import { useConnectionStore } from '~/stores/connection.store'
import { useLibraryStore } from '~/stores/library.store'
// Artifacts: what sessions published, in a grid or a list (`view`). A preset starts a session that builds a new one.
// An artifact opens in the session's built-in browser beside this screen (the Artifacts pane), or in the viewer (?id=)
// when there is no browser to drive. The server says what the user may see: their own, private until they share it,
// and what others shared on this server.
import { ArtifactFilter, ArtifactKind, ArtifactVisibility, ARTIFACT_VIEW, errorText, formatSize, timeAgo, type Artifact } from '~/lib/library/types'
import { ARTIFACT_PRESETS, type ArtifactPreset } from '~/lib/library/presets'

const props = defineProps<{ view: 'grid' | 'list' }>()
const emit = defineEmits<{ 'update:view': [view: 'grid' | 'list'] }>()

const connection = useConnectionStore()
const library = useLibraryStore()
const store = useSessionStore()
const route = useRoute()
const router = useRouter()
const { openSearch } = useSearch()
const { embedded, openArtifact } = useArtifactOpen()
const { isOpen } = usePanes()

const FILTERS = [
  { label: tt('All'), value: ArtifactFilter.ALL },
  { label: tt('Yours'), value: ArtifactFilter.MINE },
  { label: tt('Shared'), value: ArtifactFilter.SHARED }
]
const filter = ref(ArtifactFilter.ALL)
const items = ref<Artifact[]>([])
const loaded = ref(false)
const error = ref('')
const thumbs = ref<Record<string, string>>({})

const openId = computed(() => (typeof route.query.id === 'string' ? route.query.id : ''))
// The browser pane shows beside the catalog when this session has one open (it opened from here, or before).
const paneSession = computed(() => embedded.value && isOpen('browser') ? store.current : undefined)

// Beside the catalog on a wide screen; on a narrow one it covers it, as the session's panes do.
const wide = ref(true)
let widthQuery: MediaQueryList | undefined
const onWidth = (e: MediaQueryListEvent) => (wide.value = e.matches)
onMounted(() => {
  widthQuery = window.matchMedia('(min-width: 1024px)')
  wide.value = widthQuery.matches
  widthQuery.addEventListener('change', onWidth)
})
onBeforeUnmount(() => widthQuery?.removeEventListener('change', onWidth))

function close() {
  router.replace({ query: { ...route.query, id: undefined } })
}

let seq = 0
async function load() {
  if (!connection.version) return
  const n = ++seq
  try {
    const list = await library.listArtifacts({ filter: filter.value })
    if (n !== seq) return
    items.value = list
    error.value = ''
    void loadPreviews(list)
  } catch (e) {
    if (n === seq) error.value = errorText(e)
  } finally {
    if (n === seq) loaded.value = true
  }
}
onMounted(load)
watch(() => connection.version, () => {
  seq++
  previewRun++
  previewTried.clear()
  items.value = []
  thumbs.value = {}
  loaded.value = false
  void load()
})
onBeforeUnmount(() => {
  seq++
  previewRun++
})
watch(filter, load)

// A page's picture of the version on the card. The server keeps one per version; a missing or stale one is taken by
// the client's browser (never in this origin), one artifact at a time, and the icon stands in until it arrives.
const previewTried = new Set<string>()
let previewRun = 0

async function thumbUrl(a: Artifact) {
  if (!connection.version || thumbs.value[a.id]) return
  try {
    const run = previewRun
    const url = await library.artifactUrl(a.id, { thumbnail: true })
    if (run === previewRun && url) thumbs.value = { ...thumbs.value, [a.id]: url }
  } catch {
    // The icon stays.
  }
}

async function loadPreviews(list: Artifact[]) {
  if (!connection.version) return
  const run = ++previewRun
  for (const a of list) {
    if (run !== previewRun) return
    if (a.kind !== ArtifactKind.PAGE || !a.current) continue
    if (a.thumbnail) void thumbUrl(a)
    if (a.thumbnailVersion === a.current.number) continue
    const key = `${a.id}:${a.current.number}`
    if (previewTried.has(key)) continue
    previewTried.add(key)
    try {
      const updated = await library.capturePreview(a.id, a.current.number)
      if (run !== previewRun) return
      if (!updated) continue
      items.value = items.value.map(x => x.id === updated.id ? updated : x)
      await thumbUrl(updated)
    } catch {
      // No browser on this machine, or the server refused: the icon stays.
    }
  }
}

// A preset starts a session whose first prompt is the command, waiting for what to build.
function make(p: ArtifactPreset) {
  if (p.soon || !p.prompt) return
  void navigateTo({ path: '/', query: { new: '1', draft: p.prompt } })
}

async function open(a: Artifact) {
  await openArtifact(a.id)
}

function look(a: Artifact) {
  return ARTIFACT_VIEW[a.kind]
}
const isShared = (a: Artifact) => a.visibility === ArtifactVisibility.SHARED || a.visibility === ArtifactVisibility.PUBLIC
const subtitle = (a: Artifact) => {
  const who = a.mine ? '' : `${a.ownerName || 'Someone else'} · `
  return `${who}${timeAgo(a.updatedAt)}`
}

function onDeleted() {
  close()
  load()
}
</script>

<template>
  <ArtifactsViewer
    v-if="openId"
    :id="openId"
    class="pt-11"
    @close="close"
    @changed="load"
    @deleted="onDeleted"
  />
  <div
    v-else
    class="flex h-full min-h-0"
  >
    <PageShell
      class="min-w-0 flex-1"
      :title="tt('Artifacts')"
    >
      <div class="flex flex-col gap-3">
        <h2 class="m-0 text-[11.5px] font-medium tracking-wide text-muted">
          {{ tt('Make something new') }}
        </h2>
        <div class="grid grid-cols-3 gap-[22px] max-lg:grid-cols-2 max-sm:gap-3.5">
          <button
            v-for="p in ARTIFACT_PRESETS"
            :key="p.key"
            type="button"
            :data-preset="p.key"
            :disabled="!!p.soon"
            class="group flex min-w-0 flex-col text-left disabled:cursor-default"
            :title="p.hint"
            @click="make(p)"
          >
            <span
              class="relative flex aspect-[16/8.7] w-full items-center justify-center overflow-hidden rounded-2xl transition-transform"
              :class="p.soon ? 'grayscale brightness-[.88]' : 'group-hover:scale-[1.015]'"
              :style="{ background: p.tint }"
            >
              <ScheduledPreset :kind="p.key" />
              <UiIcon
                :name="p.icon"
                :size="'clamp(34px, 8vw, 54px)'"
                class="relative text-white/90"
              />
              <span
                v-if="p.soon"
                class="absolute top-2.5 right-2.5 rounded-md border border-white/20 bg-black/20 px-1.5 py-[2px] text-[10px] tracking-wide text-white/80"
              >{{ tt('soon') }}</span>
            </span>
            <span
              class="mt-2.5 truncate px-0.5 text-[15px] tracking-[-.01em]"
              :class="p.soon ? 'text-muted' : 'text-strong'"
            >{{ p.label }}</span>
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <PageTabs
          v-model="filter"
          :tabs="FILTERS"
          :label="tt('Filter')"
        />
        <span class="flex-1" />
        <UiIconButton
          icon="search"
          :label="tt('Search artifacts')"
          @click="openSearch('artifacts')"
        />
        <button
          type="button"
          :aria-label="props.view === 'grid' ? tt('Show as list') : tt('Show as grid')"
          :title="props.view === 'grid' ? tt('Show as list') : tt('Show as grid')"
          class="flex size-8 items-center justify-center text-toned hover:text-strong"
          @click="emit('update:view', props.view === 'grid' ? 'list' : 'grid')"
        >
          <UiIcon
            :name="props.view === 'grid' ? 'list' : 'grid'"
            :size="16"
          />
        </button>
      </div>

      <p
        v-if="error"
        role="alert"
        class="m-0 border border-l-2 border-default border-l-bad px-2.5 py-1.5 text-[12.5px] text-toned"
      >
        {{ error }}
      </p>
      <p
        v-else-if="loaded && !items.length"
        class="m-0 text-[12.5px] text-muted"
      >
        {{ filter !== ArtifactFilter.ALL ? tt('Nothing matches.') : tt('Nothing published yet. Ask an agent to publish a report or a page as an artifact and it stays here after the session, private until you share it.') }}
      </p>

      <div
        v-if="props.view === 'grid'"
        class="grid grid-cols-3 gap-3.5 max-md:grid-cols-2 max-sm:grid-cols-1"
      >
        <button
          v-for="a in items"
          :key="a.id"
          type="button"
          :data-artifact="a.id"
          class="flex flex-col border border-line bg-surface text-left text-toned hover:border-line-strong"
          @click="open(a)"
        >
          <span
            class="flex h-[110px] w-full items-center justify-center overflow-hidden border-b border-line"
            :style="{ background: look(a).tint, color: look(a).color }"
          >
            <img
              v-if="thumbs[a.id]"
              :src="thumbs[a.id]"
              alt=""
              class="size-full object-cover object-top"
            >
            <UiIcon
              v-else
              :name="look(a).icon"
              :size="34"
            />
          </span>
          <span class="flex w-full items-center gap-3 px-3.5 py-3">
            <span class="flex min-w-0 flex-1 flex-col gap-[2px]">
              <span class="truncate text-[13px] text-strong">{{ a.title }}</span>
              <span class="truncate text-[11.5px] text-muted">{{ look(a).label }} · {{ subtitle(a) }}</span>
            </span>
            <UiIcon
              v-if="isShared(a)"
              name="globe-share"
              class="text-toned"
              :aria-label="tt('Shared')"
            />
          </span>
        </button>
      </div>

      <div
        v-else
        class="flex flex-col"
      >
        <button
          v-for="a in items"
          :key="a.id"
          type="button"
          :data-artifact="a.id"
          class="flex items-center gap-3 border-b border-line px-1 py-2.5 text-left text-toned hover:bg-hover"
          @click="open(a)"
        >
          <span
            class="flex size-8 shrink-0 items-center justify-center overflow-hidden"
            :style="{ background: look(a).tint, color: look(a).color }"
          >
            <img
              v-if="thumbs[a.id]"
              :src="thumbs[a.id]"
              alt=""
              class="size-full object-cover object-top"
            >
            <UiIcon
              v-else
              :name="look(a).icon"
            />
          </span>
          <span class="min-w-0 flex-1 truncate text-[13px] text-strong">{{ a.title }}</span>
          <span class="w-[70px] shrink-0 text-[11.5px] text-muted max-sm:hidden">{{ formatSize(a.current?.ref?.size ?? 0n) }}</span>
          <span class="w-[150px] shrink-0 truncate text-[11.5px] text-muted">{{ subtitle(a) }}</span>
          <UiIcon
            v-if="isShared(a)"
            name="globe-share"
            class="shrink-0 text-toned"
            :aria-label="tt('Shared')"
          />
        </button>
      </div>
    </PageShell>
    <div
      v-if="paneSession"
      class="shrink-0 border-line"
      :class="wide ? 'h-full w-[min(600px,50%)] border-l' : 'fixed inset-x-0 top-11 bottom-0 z-20 border-t bg-default'"
    >
      <BrowserPane
        :session="paneSession"
        menu=""
      />
    </div>
  </div>
</template>
