<script setup lang="ts">
import type { PanelControls } from '~~/modules/ui/types'
import { useArtifactList } from '~/composables/artifacts/useArtifactList'
import { useConnectionStore } from '~/stores/connection.store'
import { ArtifactFilter, ARTIFACT_VIEW, timeAgo } from '~/lib/library/types'
import type { SessionState } from '~/lib/session/types'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()

const connection = useConnectionStore()
const { openArtifact } = useArtifactOpen()
const { items, loaded, error, reset } = useArtifactList(
  () => ({ filter: ArtifactFilter.MINE, sessionId: props.session.meta.id })
)
watch([() => props.session.meta.id, () => connection.version], reset, { immediate: true })
</script>

<template>
  <UiPanel
    :label="tt('Artifacts of this session')"
    :controls="controls"
    :title="tt('Artifacts of this session')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="bar"
    >
      {{ error }}
    </UiNotice>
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
        @click="openArtifact(a.id)"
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
  </UiPanel>
</template>
