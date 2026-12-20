<script setup lang="ts">
import type { ArtifactContext } from '~/lib/library/artifactContext'

defineProps<{ card: ArtifactContext, removable?: boolean }>()
defineEmits<{ remove: [] }>()
</script>

<template>
  <span class="flex min-w-0 items-start gap-2 border border-default bg-raised p-2 text-xs">
    <span
      class="flex size-6 shrink-0 items-center justify-center rounded-chip bg-accent/10 text-accent"
      :title="tt('Artifact')"
    >
      <UiIcon
        name="page"
        :size="15"
      />
    </span>
    <span class="min-w-0 flex-1">
      <span class="flex min-h-6 items-center gap-2">
        <span
          class="truncate font-medium text-strong"
          :title="card.title"
        >{{ card.title }}</span>
        <span
          class="shrink-0 text-muted"
          :title="tt('Version {0}', [card.version])"
        >{{ `v${card.version}` }}</span>
      </span>
      <span
        v-if="card.selection"
        class="block max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-toned select-text"
      >{{ card.selection }}</span>
    </span>
    <UiIconButton
      v-if="removable"
      icon="close"
      :label="tt('Remove {0}', [card.title])"
      :size="24"
      :icon-size="13"
      @click="$emit('remove')"
    />
  </span>
</template>
