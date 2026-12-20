<script setup lang="ts">
import { useArtifactViewer } from '~/composables/artifacts/useArtifactViewer'
import { useCopyText } from '~/composables/platform/useCopyText'
import { ArtifactVisibility, type Artifact } from '~/lib/library/types'

const props = defineProps<{ item: Artifact, serverOnly?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const open = ref(false)
const { openArtifact } = useArtifactOpen()
const toast = useToast()
const copy = useCopyText({ color: 'neutral' })
const refresh = () => emit('changed')
const { artifact, actions, draft, saving, confirming, error } = useArtifactViewer(
  () => props.item.id, refresh, refresh, () => props.item
)
const choices = computed(() => [
  { value: ArtifactVisibility.PRIVATE, label: tt('Private'), hint: tt('Only you') },
  { value: ArtifactVisibility.SHARED, label: tt('Organisation'), hint: tt('Everyone on this server, signed in') },
  { value: ArtifactVisibility.PUBLIC, label: tt('Public'), hint: tt('Anyone the link reaches') }
])

function dismiss() {
  if (saving.value) return
  draft.value = undefined
  confirming.value = false
  error.value = ''
}

function edit(remove: boolean) {
  open.value = false
  if (remove) return actions.remove()
  actions.startRename()
}

function toggleIndexing() {
  return actions.setAccess(ArtifactVisibility.PUBLIC, !artifact.value?.indexable)
}

async function run(action: () => unknown) {
  open.value = false
  await action()
  if (error.value) {
    toast.add({ title: error.value, color: 'error' })
    error.value = ''
  }
}
</script>

<template>
  <UiMenu
    v-model:open="open"
    :label="tt('Actions for {0}', [item.title])"
    size="lg"
  >
    <UiMenuItem
      v-if="!serverOnly"
      icon="external"
      @click="run(() => openArtifact(item.id, 'external'))"
    >
      {{ tt('Open in external browser') }}
    </UiMenuItem>
    <UiMenuItem
      v-if="item.mine"
      icon="edit"
      :disabled="saving"
      @click="edit(false)"
    >
      {{ tt('Rename') }}
    </UiMenuItem>
    <UiMenuItem
      v-if="item.shareUrl"
      icon="link"
      @click="run(() => copy(item.shareUrl, tt('Link copied')))"
    >
      {{ tt('Copy link') }}
    </UiMenuItem>
    <UiMenuItem
      icon="download"
      @click="run(actions.download)"
    >
      {{ tt('Download') }}
    </UiMenuItem>
    <template v-if="item.mine">
      <div class="mt-1 border-t border-line px-2 pt-2 pb-1 text-xs text-muted">
        {{ tt('Who can open it') }}
      </div>
      <UiMenuItem
        v-for="choice in choices"
        :key="choice.value"
        role="menuitemradio"
        reserve
        :checked="artifact?.visibility === choice.value"
        :description="choice.hint"
        :disabled="saving"
        @click="run(() => actions.setAccess(choice.value, serverOnly ? false : undefined))"
      >
        {{ choice.label }}
      </UiMenuItem>
      <UiMenuItem
        v-if="!serverOnly && artifact?.visibility === ArtifactVisibility.PUBLIC"
        role="menuitemcheckbox"
        reserve
        :checked="artifact.indexable"
        :disabled="saving"
        @click="run(toggleIndexing)"
      >
        {{ tt('Let search engines index the public page') }}
      </UiMenuItem>
      <div class="my-1 h-px bg-line" />
      <UiMenuItem
        icon="trash"
        danger
        :disabled="saving"
        @click="edit(true)"
      >
        {{ tt('Delete') }}
      </UiMenuItem>
    </template>
  </UiMenu>
  <UiModal
    v-if="item.mine && (draft || confirming)"
    open
    as="form"
    data-settings-controls
    class="max-h-full w-full max-w-sm overflow-hidden bg-default"
    :label="draft ? tt('Rename') : tt('Delete')"
    @dismiss="dismiss"
    @submit.prevent="draft ? actions.saveTitle() : actions.remove()"
  >
    <header class="dialog-head">
      <h2 class="dialog-title">
        {{ draft ? tt('Rename') : tt('Delete') }} · {{ item.title }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        :disabled="saving"
        @click="dismiss"
      />
    </header>
    <div class="dialog-body flex flex-col gap-3">
      <label
        v-if="draft"
        class="dialog-field"
      >
        {{ tt('Title') }}
        <UiInput
          v-model="draft.title"
          size="regular"
          :aria-label="tt('Title')"
          :disabled="saving"
          maxlength="200"
        />
      </label>
      <p
        v-else
        class="set-desc"
      >
        {{ tt('This permanently deletes the artifact.') }}
      </p>
      <UiNotice
        v-if="error"
        variant="error"
      >
        {{ error }}
      </UiNotice>
    </div>
    <div class="dialog-actions">
      <UiButton
        size="md"
        :disabled="saving"
        @click="dismiss"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        type="submit"
        :variant="draft ? 'primary' : 'outline'"
        :tone="draft ? 'default' : 'danger'"
        :disabled="saving || !!(draft && !draft.title.trim())"
      >
        {{ draft ? tt('Save') : tt('Delete for good') }}
      </UiButton>
    </div>
  </UiModal>
</template>
