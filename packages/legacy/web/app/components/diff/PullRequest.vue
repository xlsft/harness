<script setup lang="ts">
import { usePullRequest } from '~/composables/review/usePullRequest'

const props = defineProps<{ sessionId: string }>()
const open = defineModel<boolean>('open', { default: false })
const { draft, form, state, canCreate, create } = usePullRequest(() => props.sessionId, open)

const facts = computed<string>(() => {
  const d = draft.value
  if (!d) return ''
  return [`${d.commits} ${d.commits === 1 ? 'commit' : 'commits'}`, d.needsPush && 'the branch is pushed first', d.dirty && 'uncommitted changes stay out of it'].filter(Boolean).join('; ')
})
</script>

<template>
  <UiModal
    :open="open"
    :label="tt('Create pull request')"
    data-settings-controls
    class="max-h-full w-full max-w-lg overflow-hidden bg-default"
    @dismiss="open = false"
  >
    <header class="dialog-head">
      <div class="min-w-0 flex-1">
        <h2 class="dialog-title">
          {{ tt('Create pull request') }}
        </h2>
        <p class="set-desc mt-1 wrap-anywhere">
          {{ draft ? `${draft.headBranch} into ${draft.baseBranch} in ${draft.repositoryKey}` : tt('Reading the branch') }}
        </p>
      </div>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="open = false"
      />
    </header>
    <div class="dialog-body">
      <div class="flex flex-col gap-3">
        <p
          v-if="state.error"
          role="alert"
          class="m-0 rounded-box border border-bad px-3 py-2 text-[12px] text-bad"
        >
          {{ state.error }}
        </p>
        <p
          v-if="state.loading"
          class="m-0 flex items-center gap-2 text-[12px] text-muted"
        >
          <UiLoader variant="inline" /> {{ tt('The agent is drafting the title and description') }}
        </p>
        <template v-if="draft">
          <p
            v-if="draft.note"
            class="set-tile p-3 text-xs text-muted"
          >
            {{ draft.note }}
          </p>
          <label class="dialog-field">
            {{ tt('Title') }}
            <UiInput
              v-model="form.title"
              size="regular"
              :aria-label="tt('Title')"
              class="w-full"
            />
          </label>
          <label class="dialog-field">
            {{ tt('Description') }}
            <UiTextarea
              v-model="form.body"
              :aria-label="tt('Description')"
              rows="10"
              variant="plain"
            />
          </label>
          <label class="dialog-field">
            {{ tt('Base branch') }}
            <UiInput
              v-model="form.baseBranch"
              size="regular"
              :aria-label="tt('Base branch')"
              class="w-full"
            />
          </label>
          <div class="dialog-option">
            <UiToggle
              v-model="form.draft"
              :label="tt('Open as a draft')"
            /> {{ tt('Open as a draft') }}
          </div>
          <div class="dialog-option">
            <UiToggle
              v-model="form.monitor"
              :label="tt('Watch it for auto-fix')"
            /> {{ tt('Watch it for auto-fix') }}
          </div>
          <p class="m-0 text-[11.5px] text-muted">
            {{ facts }}
          </p>
        </template>
      </div>
    </div>
    <footer class="dialog-actions">
      <UiButton
        size="md"
        tone="muted"
        @click="open = false"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        variant="primary"
        size="md"
        :disabled="!canCreate"
        @click="create"
      >
        {{ state.creating ? tt('Creating') : tt('Create') }}
      </UiButton>
    </footer>
  </UiModal>
</template>
