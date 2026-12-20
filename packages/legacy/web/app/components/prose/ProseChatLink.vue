<script setup lang="ts">
import { httpLink } from '~/composables/session/useSessionLinks'
import { ARTIFACT_VIEW, type Artifact } from '~/lib/library/types'
import { resolveLink, type LinkHint } from '~/lib/markdown/links'
import type { PreviewLinkResponse } from '~/gen/harness/agent/v1/agent_pb'
import { useConnectionStore } from '~/stores/connection.store'
import { useLinksStore } from '~/stores/links.store'

const props = defineProps<{ href?: string, target?: string, incomplete?: boolean }>()
const connection = useConnectionStore()
const links = useLinksStore()
const { kind } = useAppearance()
const openLink = useSessionLinks()
const state = ref<{
  page?: PreviewLinkResponse
  artifact?: Artifact
  image?: string
  open?: boolean
  loading?: boolean
  loaded?: string
  broken?: string
}>({})

const url = computed<URL | undefined>(() => {
  if (props.href?.startsWith('/artifacts?') || props.href?.startsWith('/artifact/')) return new URL(props.href, location.origin)
  const href = httpLink(props.href)
  return href ? new URL(href) : undefined
})
const hint = computed<LinkHint | undefined>(() => url.value && resolveLink(url.value))
const view = computed<(typeof ARTIFACT_VIEW)[keyof typeof ARTIFACT_VIEW] | undefined>(() => state.value.artifact && ARTIFACT_VIEW[state.value.artifact.kind])
const icon = computed<string | undefined>(() => hint.value?.favicon?.[kind.value] || state.value.page?.iconDataUrl)
const title = computed<string | undefined>(() => state.value.artifact?.title.trim() || state.value.page?.title.trim())
const description = computed<string | undefined>(() => state.value.page?.description.trim())
const preview = computed<boolean>(() => !!(title.value || description.value || state.value.image))
const badge = computed<string | undefined>(() => view.value?.label || hint.value?.badge)

watch([url, () => connection.version, () => props.incomplete], async ([destination, version, incomplete], _, cleanup) => {
  state.value = { loaded: state.value.loaded }
  if (!destination || !version || incomplete) return
  let active = true
  cleanup(() => {
    active = false
  })
  try {
    const id = hint.value?.artifact
    if (id) {
      const item = await links.artifact(id)
      if (!active || !item) return
      if (item.shareUrl && destination.pathname.startsWith('/artifact/') && httpLink(props.href) && new URL(item.shareUrl).origin !== destination.origin) return
      state.value.artifact = item
      return
    }
    if (!httpLink(props.href)) return
    const skipIcon = hint.value?.icon !== 'link'
    state.value.loading = !skipIcon || undefined
    const page = await links.page(destination, skipIcon)
    if (active) state.value.page = page
  } catch {
    // Keep the original Markdown and local service hints when offline or denied.
    if (active) state.value.page = undefined
  } finally {
    if (active) state.value.loading = undefined
  }
}, { immediate: true })

watch([() => state.value.open, () => state.value.page, () => state.value.artifact], async ([open, page, artifact], _, cleanup) => {
  if (!open || state.value.image) return
  let active = true
  cleanup(() => {
    active = false
  })
  try {
    let image: string | undefined
    if (artifact) image = await links.thumbnail(artifact)
    if (page?.imageUrl) image = (await links.image(page.imageUrl)).imageDataUrl
    if (active) state.value.image = image
  } catch {
    if (active) state.value.image = undefined
  }
})
</script>

<template>
  <ProseA
    v-if="!url || !hint"
    :href="href"
    :target="target"
  >
    <slot />
  </ProseA>
  <UTooltip
    v-else
    :delay-duration="250"
    :disabled="!preview && !state.page?.imageUrl && !state.artifact?.thumbnailVersion"
    :open="!!state.open && preview"
    :disable-hoverable-content="!preview"
    :ui="{ content: 'h-auto w-72 max-w-screen flex-col items-stretch gap-1.5 overflow-hidden rounded-box! p-2.5 leading-normal whitespace-normal' }"
    @update:open="state.open = $event || undefined"
  >
    <a
      :href="href"
      :target="target"
      data-chat-link
      class="inline-flex max-w-full items-center gap-1 rounded border border-default bg-raised px-1.5 align-middle text-xs leading-5 text-toned hover:bg-hover focus-visible:outline-accent active:bg-accent/15"
      @click="openLink($event, href)"
    >
      <span
        aria-hidden="true"
        class="grid size-3.5 shrink-0 place-items-center"
      >
        <span
          v-if="state.loading || (icon && state.loaded !== icon && state.broken !== icon)"
          class="col-start-1 row-start-1 size-full rounded-sm bg-line-strong motion-safe:animate-pulse"
        />
        <img
          v-if="icon && state.broken !== icon"
          :key="icon"
          :src="icon"
          alt=""
          data-favicon
          class="col-start-1 row-start-1 size-full object-contain motion-safe:transition-opacity"
          :class="{ 'opacity-0': state.loaded !== icon }"
          @load="state.loaded = icon"
          @error="state.broken = icon"
        >
        <UiIcon
          v-else-if="!state.loading"
          :name="view?.icon || hint.icon"
          :style="{ color: view?.color }"
          :size="14"
        />
      </span>
      <span
        v-if="badge"
        class="min-w-0 max-w-56 truncate font-medium text-strong"
      >{{ badge }}</span>
      <span
        v-if="title && title !== badge"
        class="min-w-0 max-w-56 truncate"
      >{{ title }}</span>
      <span
        v-else-if="!badge"
        class="min-w-0 max-w-56 truncate"
      ><slot>{{ href }}</slot></span>
    </a>
    <template #content>
      <span class="truncate font-medium text-muted">{{ url.host }}</span>
      <img
        v-if="state.image"
        :src="state.image"
        alt=""
        class="max-h-40 w-full rounded-control object-contain"
        @error="state.image = undefined"
      >
      <span
        v-if="title"
        class="wrap-anywhere font-medium text-strong"
      >{{ title }}</span>
      <span
        v-if="description"
        class="line-clamp-4 wrap-anywhere text-toned"
      >{{ description }}</span>
    </template>
  </UTooltip>
</template>
