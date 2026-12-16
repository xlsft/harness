<script setup lang="ts">
import { useSessionMove } from '~/composables/session/useSessionMove'
import type { PermissionModeName } from '~/lib/session/types'

const { open, session, hosts, host, check, checking, moving, draft, error, canMove, move } = useSessionMove()
const options = computed(() => hosts.value.map(h => ({ value: h.id, label: h.name, hint: h.unavailableReason || (h.online ? '' : tt('offline')) })))

const modeLabel = computed(() => MODE_LABEL[(check.value?.permissionMode ?? 'default') as PermissionModeName] ?? check.value?.permissionMode)

const facts = computed(() => {
  const c = check.value
  if (!c || !c.branch) return ''
  return tt('{0} from {1} in {2}: {3} commits and {4} changed files go up', [c.branch, c.base, c.repositoryKey, c.commits, c.uncommittedFiles])
})
</script>

<template>
  <UiModal
    :open="open"
    :label="tt('Move to an always-on machine')"
    data-settings-controls
    class="max-h-full w-full max-w-lg overflow-hidden bg-default"
    @dismiss="open = false"
  >
    <header class="dialog-head">
      <div class="min-w-0 flex-1">
        <h2 class="dialog-title">
          {{ tt('Move to an always-on machine') }}
        </h2>
        <p class="set-desc mt-1 wrap-anywhere">
          {{ session ? session.meta.title || tt('Untitled session') : '' }}
        </p>
      </div>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="open = false"
      />
    </header>
    <div class="dialog-body">
      <div
        class="flex flex-col gap-3 text-[12.5px]"
        data-move-dialog
      >
        <p class="m-0 text-[12px] text-muted">
          {{ tt('Your changes so far are pushed to a new branch (never to the main one), and the machine carries on from this conversation, even while this computer sleeps. The session here becomes read-only.') }}
        </p>
        <label class="dialog-field">
          {{ tt('Machine') }}
          <UiSelect
            v-model="host"
            :aria-label="tt('Machine')"
            :options="options"
            :disabled="moving"
          />
        </label>
        <p
          v-if="error"
          role="alert"
          class="m-0 rounded-box border border-bad px-3 py-2 text-[12px] text-bad"
        >
          {{ error }}
        </p>
        <p
          v-if="checking"
          class="m-0 flex items-center gap-2 text-[12px] text-muted"
        >
          <UiLoader variant="inline" /> {{ tt('Looking at what would go') }}
        </p>
        <template v-else-if="check">
          <p
            v-if="facts"
            class="m-0 text-[12px] text-toned"
          >
            {{ facts }}
          </p>
          <p class="m-0 text-[12px] text-toned">
            {{ tt('There it runs in {0} mode', [modeLabel]) }}<template v-if="check.permissionNote">
              · {{ check.permissionNote }}
            </template>
          </p>
          <ul
            v-if="check.problems.length"
            role="alert"
            class="m-0 flex list-none flex-col gap-2 rounded-box border border-bad p-3"
          >
            <li
              v-for="p in check.problems"
              :key="p.code"
              class="flex flex-col gap-0.5"
            >
              <span class="text-bad">{{ p.message }}</span>
              <span
                v-for="f in p.paths"
                :key="f"
                class="truncate font-mono text-[11.5px] text-muted"
              >{{ f }}</span>
            </li>
          </ul>
          <template v-else>
            <div
              v-if="check.working"
              class="dialog-option"
            >
              <UiToggle
                v-model="draft.stopTurn"
                :label="tt('Stop the current turn first')"
              /> {{ tt('Stop the current turn first') }}
            </div>
            <label class="dialog-field">
              {{ tt('First message there (optional)') }}
              <UiTextarea
                v-model="draft.message"
                :aria-label="tt('First message there (optional)')"
                rows="3"
                variant="plain"
                size="sm"
              />
            </label>
            <div class="dialog-option">
              <UiToggle
                v-model="draft.openPullRequest"
                :label="tt('Open a draft pull request when it lands')"
              /> {{ tt('Open a draft pull request when it lands') }}
            </div>
          </template>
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
        :disabled="!canMove"
        @click="move"
      >
        {{ moving ? tt('Moving') : tt('Move') }}
      </UiButton>
    </footer>
  </UiModal>
</template>
