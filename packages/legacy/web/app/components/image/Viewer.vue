<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'
import { COLORS, type Tool } from '~/lib/session/annotate'
import { useDraftImagesStore } from '~/stores/draftImages.store'
import { useImageMenu } from '~/composables/transcript/useImageMenu'
import { useImageActions } from '~/composables/transcript/useImageActions'
// Every image of the session, from its tools and its messages, one at a time over the whole window: a caption saying what produced it,
// the arrows and arrow keys walk through them, Esc or a click outside the image closes.
import { imageSrc } from '~/lib/session/objects'
import type { SessionState } from '~/lib/session/types'

const props = defineProps<{ session: SessionState }>()
const { url, close } = useImageViewer()
const drafts = useDraftImagesStore()
const editor = useImageMenu(useImageActions())
const preview = useTemplateRef<HTMLElement>('preview')
const settings = ref<{ tool?: Tool, color: string, stroke: number }>({ color: COLORS[0]!.value, stroke: 1 })
const add = computed(() => drafts.resolve(props.session.meta.id))

const listed = computed(() => props.session.items.flatMap((i) => {
  if (i.kind === 'tool') return (i.images ?? []).map(img => ({ url: imageSrc(img), caption: toolLabel(i) || i.name }))
  if (i.kind !== 'user') return []
  return i.attachments.filter(a => a.kind === 'image').map(a => ({ url: imageSrc({ url: a.url ?? '', object: a.object }), caption: a.name }))
}))
const images = computed<typeof listed.value>(() => {
  if (!url.value || listed.value.some(item => item.url === url.value)) return listed.value
  return [{ url: url.value, caption: tt('Image') }]
})
const at = computed(() => images.value.findIndex(i => i.url === url.value))
const current = computed(() => images.value[at.value])

async function edit(tool: Tool | null) {
  if (!tool || !current.value || !add.value) return
  if (await editor.edit(current.value.url, current.value.caption, add.value)) settings.value.tool = tool
}

function cancel() {
  settings.value.tool = undefined
  editor.close()
}

function go(step: number) {
  const next = images.value[at.value + step]
  if (next) url.value = next.url
}
watch([url, add], cancel)
onBeforeUnmount(close)
</script>

<template>
  <ComposerAttachmentPreview
    v-if="editor.state.value && settings.tool"
    :file="editor.state.value.file"
    :url="editor.state.value.url"
    :initial="{ tool: settings.tool, color: settings.color, stroke: settings.stroke }"
    @close="cancel"
    @save="editor.save($event); close()"
  />
  <UiModal
    v-else
    :open="!!current"
    :label="tt('Image')"
    placement="fullscreen"
    @dismiss="close"
    @click.self="close"
    @keydown.left.prevent.stop="go(-1)"
    @keydown.right.prevent.stop="go(1)"
  >
    <template v-if="current">
      <AppContext
        :key="current.url"
        :root="preview"
        :session="session.meta"
        inline
      />
      <div
        ref="preview"
        class="flex min-h-0 flex-1 items-center justify-center p-10"
        @click.self="close"
      >
        <img
          :src="current.url"
          :alt="current.caption"
          class="max-h-full max-w-full object-contain"
        >
      </div>
      <ComposerAnnotationToolbar
        v-if="add"
        v-model:color="settings.color"
        v-model:stroke="settings.stroke"
        :tool="settings.tool ?? null"
        @update:tool="edit"
      />
      <div class="flex shrink-0 items-center gap-3 px-4 pb-3 text-[12.5px] text-toned">
        <span class="min-w-0 flex-1 truncate">{{ current.caption }}</span>
        <UiIconButton
          icon="arrow-left"
          :label="tt('Previous image')"
          :size="30"
          :disabled="at <= 0"
          @click="go(-1)"
        />
        <span class="tabular-nums">{{ tt('{0} of {1}', [at + 1, images.length]) }}</span>
        <UiIconButton
          icon="arrow-right"
          :label="tt('Next image')"
          :size="30"
          :disabled="at >= images.length - 1"
          @click="go(1)"
        />
      </div>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        :size="30"
        class="absolute top-3 right-3"
        @click="close"
      />
    </template>
  </UiModal>
</template>
