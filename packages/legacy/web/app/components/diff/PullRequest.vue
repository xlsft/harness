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
  <UModal
    v-model:open="open"
    :title="tt('Create pull request')"
    :description="draft ? `${draft.headBranch} into ${draft.baseBranch} in ${draft.repositoryKey}` : tt('Reading the branch')"
  >
    <template #body>
      <div class="flex flex-col gap-3">
        <p
          v-if="state.error"
          role="alert"
          class="m-0 border border-bad px-3 py-2 text-[12px] text-bad"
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
            class="m-0 border border-line px-3 py-2 text-[12px] text-muted"
          >
            {{ draft.note }}
          </p>
          <label class="flex flex-col gap-1 text-[12px] text-muted">
            {{ tt('Title') }}
            <input
              v-model="form.title"
              :aria-label="tt('Title')"
              class="border border-line bg-transparent px-2 py-1 text-[12.5px] text-strong outline-none focus:border-accent"
            >
          </label>
          <label class="flex flex-col gap-1 text-[12px] text-muted">
            {{ tt('Description') }}
            <textarea
              v-model="form.body"
              :aria-label="tt('Description')"
              rows="10"
              class="resize-y border border-line bg-transparent px-2 py-1 font-mono text-[12px] text-strong outline-none focus:border-accent"
            />
          </label>
          <label class="flex flex-col gap-1 text-[12px] text-muted">
            {{ tt('Base branch') }}
            <input
              v-model="form.baseBranch"
              :aria-label="tt('Base branch')"
              class="border border-line bg-transparent px-2 py-1 text-[12.5px] text-strong outline-none focus:border-accent"
            >
          </label>
          <div class="flex items-center gap-2 text-[12px] text-muted">
            <UiToggle
              v-model="form.draft"
              :label="tt('Open as a draft')"
            /> {{ tt('Open as a draft') }}
          </div>
          <div class="flex items-center gap-2 text-[12px] text-muted">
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
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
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
      </div>
    </template>
  </UModal>
</template>
