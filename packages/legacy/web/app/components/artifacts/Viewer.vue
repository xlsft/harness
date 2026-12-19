<script setup lang="ts">
import type { PanelControls } from '~~/modules/ui/types'
import { useCopyText } from '~/composables/platform/useCopyText'
import { useArtifactViewer } from '~/composables/artifacts/useArtifactViewer'
import { ArtifactKind, ArtifactVisibility, ARTIFACT_VIEW, formatSize, timeAgo } from '~/lib/library/types'

const props = defineProps<{ id: string, controls?: PanelControls }>()
const emit = defineEmits<{ close: [], changed: [], deleted: [] }>()

const { artifact, versions, text, url, error, draft, confirming, saving, shownVersion, access, actions } = useArtifactViewer(
  () => props.id,
  () => emit('changed'),
  () => emit('deleted')
)
const copyText = useCopyText({ color: 'neutral' })

const kind = computed(() => artifact.value?.kind ?? ArtifactKind.UNSPECIFIED)
const view = computed(() => ARTIFACT_VIEW[kind.value])
const versionOptions = computed(() => versions.value.map(v => ({ value: String(v.number), label: tt('Version {0}', [v.number]), hint: timeAgo(v.createdAt) })))
const ACCESS_OPTIONS = computed(() => [
  { value: String(ArtifactVisibility.PRIVATE), label: tt('Private'), hint: tt('Only you') },
  { value: String(ArtifactVisibility.SHARED), label: tt('Organisation'), hint: tt('Everyone on this server, signed in') },
  { value: String(ArtifactVisibility.PUBLIC), label: tt('Public'), hint: tt('Anyone the link reaches') }
])

async function copyShareLink() {
  const url = artifact.value?.shareUrl
  if (url) await copyText(url, tt('Link copied'))
}
</script>

<template>
  <UiPanel
    :label="tt('Artifact')"
    :controls="controls"
    wrap-actions
  >
    <template #title>
      <UiIconButton
        :size="30"
        icon="arrow-left"
        :label="tt('Back')"
        @click="emit('close')"
      />
      <span
        v-if="artifact"
        class="flex size-6 shrink-0 items-center justify-center"
        :style="{ background: view.tint, color: view.color }"
      >
        <UiIcon
          :name="view.icon"
          :size="14"
        />
      </span>
      <form
        v-if="draft"
        class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
        @submit.prevent="actions.saveTitle"
      >
        <UiInput
          v-model="draft.title"
          :aria-label="tt('Title')"
          class="min-w-0 grow basis-24"
        />
        <UiButton
          size="sm"
          variant="primary"
          :disabled="saving"
          type="submit"
        >
          {{ tt('Save') }}
        </UiButton>
        <UiButton
          size="sm"
          variant="ghost"
          @click="draft = undefined"
        >
          {{ tt('Cancel') }}
        </UiButton>
      </form>
      <span
        v-else
        class="min-w-0 flex-1 truncate font-display text-[13.5px] text-strong"
      >
        {{ artifact?.title ?? tt('Artifact') }}
        <span
          v-if="artifact && !artifact.mine"
          class="ml-1 text-[11.5px] text-muted"
        >{{ tt('by {0}', [artifact.ownerName || tt('someone else')]) }}</span>
      </span>
    </template>
    <template #actions>
      <UiSelect
        v-if="versions.length > 1"
        v-model="shownVersion"
        class="w-[150px]"
        :options="versionOptions"
        :aria-label="tt('Version')"
      />
      <template v-if="artifact?.mine && !draft">
        <UiButton
          size="sm"
          :disabled="saving"
          @click="actions.startRename"
        >
          {{ tt('Rename') }}
        </UiButton>
        <UiSelect
          v-model="access"
          :disabled="saving"
          class="w-[150px]"
          :options="ACCESS_OPTIONS"
          :aria-label="tt('Who can open it')"
        />
        <label
          v-if="artifact.visibility === ArtifactVisibility.PUBLIC"
          class="flex items-center gap-1.5 text-[12px] text-toned"
        >
          <UiToggle
            :disabled="saving"
            :model-value="artifact.indexable"
            :label="tt('Let search engines index the public page')"
            @update:model-value="actions.setAccess(ArtifactVisibility.PUBLIC, $event)"
          />
          {{ tt('Indexed') }}
        </label>
        <UiButton
          size="sm"
          @click="copyShareLink"
        >
          {{ tt('Copy link') }}
        </UiButton>
      </template>
      <UiButton
        v-if="artifact"
        size="sm"
        @click="actions.download"
      >
        {{ tt('Download') }}
      </UiButton>
      <UiButton
        v-if="artifact?.mine"
        size="sm"
        tone="danger"
        :disabled="saving"
        @click="actions.remove"
      >
        {{ confirming ? tt('Delete for good') : tt('Delete') }}
      </UiButton>
    </template>

    <UiNotice
      v-if="error"
      variant="error"
      appearance="bar"
    >
      {{ error }}
    </UiNotice>

    <div
      v-if="!artifact"
      class="flex flex-1 items-center justify-center text-[12.5px] text-muted"
    >
      {{ error ? '' : tt('Loading') }}
    </div>
    <iframe
      v-else-if="kind === ArtifactKind.PAGE && url"
      :key="url"
      :src="url"
      :title="artifact.title"
      sandbox="allow-scripts"
      referrerpolicy="no-referrer"
      class="min-h-0 w-full flex-1 border-0 bg-surface"
    />
    <div
      v-else-if="kind === ArtifactKind.IMAGE && url"
      class="flex min-h-0 flex-1 items-start justify-center overflow-auto p-4"
    >
      <img
        :src="url"
        :alt="artifact.title"
        class="max-w-full"
      >
    </div>
    <iframe
      v-else-if="kind === ArtifactKind.PDF && url"
      :src="url"
      :title="artifact.title"
      class="min-h-0 w-full flex-1 border-0"
    />
    <div
      v-else-if="kind === ArtifactKind.MARKDOWN && text"
      class="min-h-0 flex-1 overflow-auto px-6 py-4"
    >
      <MarkdownBlock :text="text" />
    </div>
    <pre
      v-else-if="kind === ArtifactKind.TEXT && text"
      class="m-0 min-h-0 flex-1 overflow-auto p-4 font-mono text-[12px] text-toned"
    >{{ text }}</pre>
    <div
      v-else
      class="flex flex-1 flex-col items-center justify-center gap-2 text-[12.5px] text-muted"
    >
      <span>{{ artifact.current?.ref?.name }} · {{ formatSize(artifact.current?.ref?.size ?? 0n) }}</span>
      <span>{{ tt('This file is not shown here. Download it to open it.') }}</span>
    </div>
  </UiPanel>
</template>
