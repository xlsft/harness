<script setup lang="ts">
import { SplitterGroup, SplitterPanel } from 'reka-ui'
import { usePaneViewport } from '~/composables/panes/usePaneViewport'
import { useArtifactCatalog } from '~/composables/artifacts/useArtifactCatalog'
import { ArtifactKind, ArtifactFilter, ArtifactVisibility, ARTIFACT_VIEW, formatSize, timeAgo, type Artifact } from '~/lib/library/types'
import { ARTIFACT_PRESETS, type ArtifactPreset } from '~/lib/library/presets'

const props = defineProps<{ view: 'grid' | 'list', serverOnly?: boolean, query?: string }>()
const emit = defineEmits<{ 'create': [prompt: string], 'update:view': [view: 'grid' | 'list'] }>()

const { items, loaded, error, filter, thumbnail, discardThumbnail, canRetryPreview, retryPreview, load } = useArtifactCatalog(props.serverOnly, () => props.query ?? '')
const store = useSessionStore()
const { openSearch } = useSearch()
const { embedded, openArtifact } = useArtifactOpen()
const { isOpen, closePane } = usePanes()

const { wide } = usePaneViewport(ref<number>(0))
const route = useRoute()
const router = useRouter()
watch([() => route.query.id, loaded], ([id, ready]) => {
  if (!ready || typeof id !== 'string' || !id) return
  void router.replace({ query: { ...route.query, id: undefined } })
  void openArtifact(id)
}, { immediate: true })

const FILTERS = [
  { label: tt('All'), value: ArtifactFilter.ALL },
  { label: tt('Yours'), value: ArtifactFilter.MINE },
  { label: tt('Shared'), value: ArtifactFilter.SHARED }
]
const grid = computed<boolean>(() => props.view === 'grid')
const paneSession = computed(() => embedded.value && isOpen('browser') ? store.current : undefined)

function make(p: ArtifactPreset) {
  if (p.soon || !p.prompt) return
  if (props.serverOnly) return emit('create', p.prompt)
  void navigateTo({ path: '/', query: { new: '1', draft: p.prompt } })
}

function look(a: Artifact) {
  return ARTIFACT_VIEW[a.kind]
}
const isShared = (a: Artifact) => a.visibility === ArtifactVisibility.SHARED || a.visibility === ArtifactVisibility.PUBLIC
const subtitle = (a: Artifact) => {
  const who = a.mine ? '' : `${a.ownerName || 'Someone else'} · `
  return `${who}${timeAgo(a.updatedAt)}`
}
</script>

<template>
  <SplitterGroup
    direction="horizontal"
    auto-save-id="harness-artifacts"
    class="h-full min-h-0"
  >
    <SplitterPanel
      id="catalog"
      :order="0"
      :min-size="20"
      class="min-w-0"
    >
      <PageShell
        class="min-w-0 flex-1"
        :title="tt('Artifacts')"
      >
        <div
          class="@container flex flex-col gap-3"
        >
          <h2 class="m-0 text-[11.5px] font-medium tracking-wide text-muted">
            {{ tt('Make something new') }}
          </h2>
          <div class="grid grid-cols-2 gap-3.5 @lg:grid-cols-3 @4xl:grid-cols-6 @5xl:gap-5">
            <ArtifactsPreset
              v-for="preset in ARTIFACT_PRESETS"
              :key="preset.key"
              :preset="preset"
              @click="make(preset)"
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <UiTabs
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
          <UiIconButton
            :icon="grid ? 'list' : 'grid'"
            :label="grid ? tt('Show as list') : tt('Show as grid')"
            :size="32"
            :icon-size="16"
            @click="emit('update:view', grid ? 'list' : 'grid')"
          />
        </div>

        <UiNotice
          v-if="error"
          variant="error"
        >
          {{ error }}
        </UiNotice>
        <UiEmpty
          v-else-if="loaded && !items.length"
          :title="filter !== ArtifactFilter.ALL ? tt('Nothing matches.') : tt('Nothing published yet. Ask an agent to publish a report or a page as an artifact and it stays here after the session, private until you share it.')"
        />

        <div class="@container">
          <div :class="grid ? 'grid grid-cols-1 gap-3.5 @xl:grid-cols-2 @4xl:grid-cols-3' : 'flex flex-col'">
            <div
              v-for="a in items"
              :key="a.id"
              class="relative flex min-w-0 items-center border-line"
              :class="grid ? 'overflow-hidden rounded-box border bg-surface hover:border-line-strong' : 'border-b hover:bg-hover'"
            >
              <component
                :is="serverOnly ? 'a' : 'button'"
                :type="serverOnly ? undefined : 'button'"
                :href="serverOnly ? '/artifact/' + encodeURIComponent(a.id) : undefined"
                :target="serverOnly ? '_blank' : undefined"
                rel="noopener noreferrer"
                :data-artifact="a.id"
                class="flex min-w-0 flex-1 text-left text-toned"
                :class="grid ? 'flex-col' : 'items-center gap-3 px-1 py-2.5'"
                @click="!serverOnly && openArtifact(a.id)"
              >
                <span
                  class="flex items-center justify-center overflow-hidden"
                  :class="grid ? 'aspect-[2/1] w-full border-b border-line' : 'size-8 shrink-0'"
                  :style="{ background: look(a).tint, color: look(a).color }"
                >
                  <img
                    v-if="thumbnail(a)"
                    :key="thumbnail(a)"
                    :src="thumbnail(a)"
                    alt=""
                    class="size-full object-cover object-top"
                    @error="discardThumbnail(a, $event)"
                  >
                  <iframe
                    v-else-if="serverOnly && grid && a.kind === ArtifactKind.PAGE && a.current"
                    sandbox=""
                    tabindex="-1"
                    aria-hidden="true"
                    loading="lazy"
                    referrerpolicy="no-referrer"
                    class="pointer-events-none size-full border-0"
                    :src="'/api/artifacts/' + encodeURIComponent(a.id) + '/content?version=' + a.current.number"
                  />
                  <UiIcon
                    v-else
                    :name="look(a).icon"
                    :size="grid ? 34 : undefined"
                  />
                </span>
                <span
                  class="flex min-w-0 items-center gap-3"
                  :class="grid ? 'w-full py-3 pr-11 pl-3.5' : 'flex-1'"
                >
                  <span class="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <span class="truncate text-[13px] text-strong">{{ a.title }}</span>
                    <span
                      v-if="grid"
                      class="truncate text-[11.5px] text-muted"
                    >{{ look(a).label }} · {{ subtitle(a) }}</span>
                  </span>
                  <template v-if="!grid">
                    <span class="hidden w-[70px] shrink-0 @lg:block text-[11.5px] text-muted max-sm:hidden">{{ formatSize(a.current?.ref?.size ?? 0n) }}</span>
                    <span class="hidden w-[150px] shrink-0 truncate text-[11.5px] text-muted @2xl:block">{{ subtitle(a) }}</span>
                  </template>
                  <UiIcon
                    v-if="isShared(a)"
                    name="globe-share"
                    class="shrink-0 text-toned"
                    :aria-label="tt('Shared')"
                  />
                </span>
              </component>
              <UiIconButton
                v-if="canRetryPreview(a)"
                icon="retry"
                :label="tt('Try again')"
                :class="grid ? 'absolute top-2 right-2 bg-default' : 'shrink-0'"
                @click="retryPreview(a)"
              />
              <div
                :class="grid ? 'absolute right-2 bottom-4' : 'shrink-0'"
              >
                <ArtifactsActions
                  :server-only="serverOnly"
                  :item="a"
                  @changed="load"
                />
              </div>
            </div>
          </div>
        </div>
      </PageShell>
    </SplitterPanel>
    <UiSplitHandle
      v-if="wide && paneSession"
      dir="row"
    />
    <component
      :is="wide ? SplitterPanel : 'div'"
      v-if="paneSession"
      v-bind="wide ? { id: 'preview', order: 1, defaultSize: 50, minSize: 20 } : {}"
      class="z-20 min-w-0"
      :class="wide ? 'relative h-full' : 'fixed inset-x-0 top-11 bottom-0 border-t border-line bg-default'"
    >
      <BrowserPane
        :session="paneSession"
        :controls="{ close: () => closePane('browser') }"
        menu=""
      />
    </component>
  </SplitterGroup>
</template>
