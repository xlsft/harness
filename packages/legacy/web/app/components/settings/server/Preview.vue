<script setup lang="ts">
import { useAppearance } from '~/composables/settings/useAppearance'
import type { ServerBranding } from '~/gen/harness/auth/v1/directory_pb'
import { resolveServerThemes } from '~/themes/import'
import type { ThemeKind } from '~/themes'

const props = defineProps<{ draft: ServerBranding }>()
const { kind } = useAppearance()
const mode = ref<ThemeKind>(kind.value)
const colors = computed(() => resolveServerThemes(props.draft)[mode.value].tokens)
const modes = [{ value: 'dark', label: tt('Dark') }, { value: 'light', label: tt('Light') }] as const
const rows = [
  { label: tt('New session'), icon: 'plus' },
  { label: tt('Artifacts'), icon: 'copy' },
  { label: tt('Scheduled'), icon: 'clock' },
  { label: tt('Extensions'), icon: 'sliders' }
] as const
const MIN_WIDTH = 120
const MAX_WIDTH = 340
const width = ref(242)
const start = ref<number>()

function resize(value: number) {
  width.value = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value))
}

function begin(event: PointerEvent) {
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  start.value = event.clientX - (handle.offsetLeft + handle.offsetWidth / 2)
}
</script>

<template>
  <section class="mt-4 flex flex-col gap-3">
    <div class="flex items-center justify-between gap-3">
      <div>
        <h3 class="text-[13px] font-semibold text-strong">
          {{ tt('Sidebar preview') }}
        </h3>
        <p class="set-desc mt-1">
          {{ tt('Drag the divider to see the short and long logos.') }}
        </p>
      </div>
      <UiTabs
        v-model="mode"
        :tabs="modes"
        :label="tt('Preview theme')"
      />
    </div>
    <div
      class="relative flex overflow-hidden rounded-box border border-line select-none"
      :style="{ background: colors.ground }"
    >
      <div
        aria-hidden="true"
        inert
        class="pointer-events-none shrink-0 max-w-[calc(100%-24px)] py-2"
        :style="{ width: width + 'px', background: colors.surface, color: colors.text }"
      >
        <div class="@container flex h-9 items-center gap-0.5 pr-3 pl-3.5">
          <AppBrand
            sidebar
            :preview="draft"
            :mode="mode"
          >
            <UiWordmark class="hidden h-3 w-auto shrink-0 @[164px]:block" />
            <UiMark
              :width="18"
              class="shrink-0 @[164px]:hidden"
            />
          </AppBrand>
          <span class="flex-1" />
          <span class="flex size-7 shrink-0 items-center justify-center"><UiIcon name="search" /></span>
        </div>
        <div
          v-for="row in rows"
          :key="row.icon"
          class="flex h-7 items-center gap-2 px-3.5 text-xs"
        >
          <UiIcon
            :name="row.icon"
            :size="14"
          /><span class="truncate">{{ row.label }}</span>
        </div>
      </div>
      <div
        role="separator"
        tabindex="0"
        aria-orientation="vertical"
        :aria-label="tt('Sidebar width')"
        :aria-valuenow="width"
        :aria-valuemin="MIN_WIDTH"
        :aria-valuemax="MAX_WIDTH"
        class="group relative -mx-2 flex w-4 shrink-0 touch-none cursor-col-resize items-center justify-center"
        @pointerdown="begin"
        @pointermove="start !== undefined && resize($event.clientX - start)"
        @lostpointercapture="start = undefined"
        @keydown.left.prevent="resize(width - 12)"
        @keydown.right.prevent="resize(width + 12)"
        @keydown.home.prevent="resize(MIN_WIDTH)"
        @keydown.end.prevent="resize(MAX_WIDTH)"
      >
        <span
          class="absolute inset-y-0 w-px"
          :style="{ background: colors.divider }"
        />
        <span
          class="relative h-9 w-1 rounded-chip group-hover:bg-accent!"
          :style="{ background: colors.dimmed }"
        />
      </div>
      <div
        inert
        aria-hidden="true"
        class="pointer-events-none flex flex-1 flex-col gap-3 overflow-hidden p-5"
      >
        <span
          class="h-5 w-1/2 self-end rounded-box"
          :style="{ background: colors.raised }"
        />
        <span
          v-for="n in 3"
          :key="n"
          class="h-1.5 rounded-chip last:w-2/3"
          :style="{ background: colors.line }"
        />
      </div>
    </div>
  </section>
</template>
