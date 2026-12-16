<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
import type { ToolItem } from '~/lib/session/types'
import { saveFile } from '~/lib/download'
import { useVisualFrame } from '~/composables/panes/useVisualFrame'

const props = defineProps<{ versions: ToolItem[], sessionId: string }>()
const toast = useToast()
const copyText = useCopyText({ color: 'neutral' })

const index = ref(props.versions.length - 1)
watch(() => props.versions.length, (n) => {
  index.value = n - 1
})
const t = computed(() => props.versions[index.value] ?? props.versions[props.versions.length - 1]!)
const id = computed(() => String(t.value.input.id ?? ''))
const title = computed(() => String(t.value.input.title ?? '') || 'Visual')
const html = computed(() => String(t.value.input.html ?? ''))
const drawing = computed(() => t.value.status === 'running' && !html.value)

const { show, update } = useVisualPane()
const opened = computed(() => ({ id: id.value || t.value.id, title: title.value, html: html.value }))
watch(opened, v => update(props.sessionId, v))
const height = ref(160)
const menu = ref(false)
const source = ref(false)

const { frame, nonce, srcdoc, replay } = useVisualFrame(
  () => props.sessionId,
  () => ({ id: id.value, html: html.value }),
  value => (height.value = Math.max(40, value))
)

async function copy() {
  menu.value = false
  await copyText(html.value, tt('HTML copied'))
}

async function download() {
  menu.value = false
  await saveFile(`${id.value || 'visual'}.html`, async () => new TextEncoder().encode(html.value), toast)
}
</script>

<template>
  <div class="border border-default bg-surface">
    <div class="flex h-9 items-center gap-1 border-b border-default pr-1.5 pl-3 text-[12px] text-muted">
      <UiIcon
        name="design"
        :size="13"
        class="mr-1"
      />
      <span class="min-w-0 flex-1 truncate text-strong">{{ title }}</span>
      <span
        v-if="versions.length > 1"
        class="flex items-center"
      >
        <UiIconButton
          icon="arrow-left"
          :label="tt('Previous version')"
          :size="24"
          :icon-size="12"
          :disabled="index === 0"
          @click="index--"
        />
        <span class="tabular-nums">{{ tt('v{0}/{1}', [index + 1, versions.length]) }}</span>
        <UiIconButton
          icon="arrow-right"
          :label="tt('Next version')"
          :size="24"
          :icon-size="12"
          :disabled="index === versions.length - 1"
          @click="index++"
        />
      </span>
      <UiIconButton
        icon="reload"
        :label="tt('Replay')"
        :size="26"
        :icon-size="13"
        @click="replay"
      />
      <UiIconButton
        icon="full"
        :label="tt('Open in side pane')"
        :size="26"
        :icon-size="13"
        @click="show(sessionId, opened)"
      />
      <UiMenu
        v-model:open="menu"
        :label="title"
      >
        <template #trigger>
          <UiIconButton
            icon="more"
            :label="tt('More')"
            :size="26"
            :icon-size="13"
            :pressed="menu"
          />
        </template>
        <UiMenuItem
          icon="code"
          @click="source = !source; menu = false"
        >
          {{ source ? tt('Hide source') : tt('View source') }}
        </UiMenuItem>
        <UiMenuItem
          icon="copy"
          @click="copy"
        >
          {{ tt('Copy HTML') }}
        </UiMenuItem>
        <UiMenuItem
          icon="download"
          @click="download"
        >
          {{ tt('Download .html') }}
        </UiMenuItem>
      </UiMenu>
    </div>
    <div
      v-if="drawing"
      class="flex h-[120px] items-center justify-center gap-2 text-[12px] text-muted"
    >
      <UiIcon
        name="loading"
        :size="13"
        spin
      />{{ tt('Drawing…') }}
    </div>
    <iframe
      v-else
      ref="frame"
      :key="nonce + index"
      :srcdoc="srcdoc"
      sandbox="allow-scripts"
      :title="title"
      class="block max-h-[80vh] w-full border-0"
      :style="{ height: `${height}px` }"
    />
    <pre
      v-if="source"
      class="m-0 max-h-[260px] overflow-auto border-t border-default px-3 py-2.5 text-[11.5px] leading-[1.55] text-toned"
    >{{ html }}</pre>
  </div>
</template>
