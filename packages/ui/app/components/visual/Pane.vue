<script setup lang="ts">
import type { PanelControls } from '~~/modules/ui/types'
import type { SessionState } from '~/lib/session/types'
import { useVisualFrame } from '~/composables/panes/useVisualFrame'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()
const { open } = useVisualPane()
const visual = computed(() => open.value[props.session.meta.id])
const { frame, nonce, srcdoc, replay } = useVisualFrame(() => props.session.meta.id, () => visual.value)
</script>

<template>
  <UiPanel
    :label="tt('Visual')"
    :controls="controls"
    :title="visual?.title ?? tt('Visual')"
    :refresh="{ label: tt('Replay') }"
    @refresh="replay"
  >
    <iframe
      v-if="srcdoc"
      ref="frame"
      :key="nonce"
      :srcdoc="srcdoc"
      :title="visual?.title"
      sandbox="allow-scripts"
      class="min-h-0 w-full flex-1 border-0"
    />
    <UiEmpty
      v-else
      variant="panel"
      tone="muted"
      :title="tt('No visual open')"
    />
  </UiPanel>
</template>
