<script setup lang="ts">
import { useEnvironmentForm } from '~/composables/environment/useEnvironmentForm'
import type { SessionState } from '~/lib/session/types'
import { basename } from '~/utils/format'

const props = defineProps<{ session: SessionState }>()
const open = defineModel<boolean>('open', { default: false })
const toast = useToast()
const { draft, state, screen, browsing, browse, addFolder, removeFolder, envErrors, varCount, save } = useEnvironmentForm(open, () => props.session.meta, (n) => {
  toast.add({
    title: tt('Environment saved'),
    description: n ? tt('Applied to {0} open {1} from their next step.', [n, n === 1 ? 'session' : 'sessions']) : tt('New sessions in this folder start with it.'),
    color: 'neutral'
  })
})

function dismiss(source: 'backdrop' | 'escape') {
  if (source === 'escape' && screen.value === 'env') screen.value = 'main'
  else open.value = false
}

const PLACEHOLDER = 'NODE_ENV=production\nGIT_AUTHOR_NAME=Your Name\n\n# Multiline values: wrap in quotes\nCONFIG="key1=val1\nkey2=val2"'
const input = 'h-9 w-full border border-accented bg-default px-3 text-[13px] text-strong outline-none focus:border-accent'
</script>

<template>
  <UiModal
    :open="open"
    :label="screen === 'env' ? tt('Environment variables') : tt('Edit environment')"
    class="max-h-full w-[min(540px,100%)] overflow-hidden bg-default"
    @dismiss="dismiss"
  >
    <div class="flex h-12 shrink-0 items-center gap-2 pr-2 pl-5">
      <UiIconButton
        v-if="screen === 'env'"
        icon="arrow-left"
        :label="tt('Back')"
        class="-ml-2"
        @click="screen = 'main'"
      />
      <h2 class="m-0 flex-1 text-[14px] font-semibold text-strong">
        {{ screen === 'env' ? tt('Environment variables') : tt('Edit environment') }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        kbd="esc"
        @click="open = false"
      />
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
      <p
        v-if="state.loading"
        class="m-0 py-6 text-center text-[12.5px] text-muted"
      >
        {{ tt('Loading…') }}
      </p>
      <p
        v-else-if="draft?.readOnly"
        class="m-0 py-6 text-center text-[12.5px] text-muted"
      >
        {{ tt('This session runs on {0}; its environment is edited there.', [session.meta.deviceName || 'another computer']) }}
      </p>

      <template v-else-if="draft && screen === 'main'">
        <label class="flex flex-col gap-1.5 text-[12.5px] text-strong">
          {{ tt('Name') }}
          <input
            v-model="draft.name"
            :class="input"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            maxlength="80"
          >
        </label>

        <div class="mt-4 mb-1.5 flex items-center text-[12.5px] text-strong">
          <span class="flex-1">{{ tt('Folders') }}</span>
          <UiButton
            size="md"
            @click="browse"
          >
            <UiIcon
              name="plus"
              :size="12"
            />{{ tt('Add') }}
          </UiButton>
        </div>
        <div class="overflow-hidden border border-line">
          <div
            v-for="f in draft.folders"
            :key="f.path"
            class="flex items-center gap-2.5 border-b border-line px-3 py-2 text-[12.5px] last:border-b-0"
          >
            <UiIcon
              name="folder"
              class="shrink-0 text-muted"
            />
            <span
              class="min-w-0 flex-1 truncate"
              :class="f.exists ? 'text-strong' : 'text-bad'"
              :title="f.path"
            >{{ basename(f.path) }}<span
              v-if="!f.exists"
              class="ml-1.5 text-[11px]"
            >{{ tt('missing') }}</span></span>
            <div
              v-if="f.branches?.length"
              class="w-[150px] shrink-0"
            >
              <UiSelect
                v-model="f.baseRef"
                :options="f.branches"
                :aria-label="tt('Branch the copy of {0} starts from', [basename(f.path)])"
              />
            </div>
            <label class="flex shrink-0 items-center gap-1.5 text-[12px] text-muted">
              <input
                v-model="f.worktree"
                type="checkbox"
              >{{ tt('Worktree') }}
            </label>
            <UiIconButton
              v-if="f.path !== draft.folder"
              icon="close"
              :label="tt('Remove {0}', [basename(f.path)])"
              :size="26"
              :icon-size="12"
              @click="removeFolder(f.path)"
            />
          </div>
        </div>

        <button
          type="button"
          class="mt-4 flex w-full items-center gap-3 border border-line px-4 py-3 text-left hover:bg-hover"
          @click="screen = 'env'"
        >
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="text-[13px] text-strong">{{ tt('Environment variables') }}</span>
            <span
              class="truncate text-[12px]"
              :class="envErrors.length ? 'text-bad' : 'text-muted'"
            >{{ envErrors.length ? `${envErrors.length} ${envErrors.length === 1 ? 'problem' : 'problems'} to fix` : varCount ? `${varCount} set for this environment` : tt('None for this environment') }}</span>
          </span>
          <UiIcon
            name="right"
            class="text-muted"
          />
        </button>
      </template>

      <template v-else-if="draft && screen === 'env'">
        <p class="m-0 mb-3 text-[12.5px] text-muted">
          {{ tt('Set for sessions started in {0}, and for the open ones from their next step.', [draft.name || basename(draft.folder)]) }}
        </p>
        <textarea
          v-model="draft.env"
          :placeholder="PLACEHOLDER"
          :aria-label="tt('Environment variables')"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
          rows="9"
          class="w-full resize-y border border-accented bg-default px-3 py-2.5 font-mono text-[12.5px] leading-[1.6] text-strong outline-none placeholder:text-dimmed focus:border-accent"
        />
        <ul
          v-if="envErrors.length"
          class="m-0 mt-2 flex list-none flex-col gap-0.5 p-0 text-[12px] text-bad"
        >
          <li
            v-for="e in envErrors"
            :key="e.line + e.message"
          >
            {{ tt('Line {0}: {1}', [e.line, e.message]) }}
          </li>
        </ul>
        <p class="m-0 mt-2 text-[12px] text-muted">
          {{ tt('In .env format. Stored encrypted on this computer and passed to sessions\' commands; never sent to the server.') }}
        </p>
      </template>

      <p
        v-if="state.error"
        class="m-0 mt-3 border border-bad px-3 py-2 text-[12px] text-bad"
      >
        {{ state.error }}
      </p>
    </div>

    <div
      v-if="draft && !draft.readOnly"
      class="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3"
    >
      <template v-if="screen === 'main'">
        <UiButton
          size="lg"
          @click="open = false"
        >
          {{ tt('Cancel') }}
        </UiButton>
        <UiButton
          size="lg"
          variant="primary"
          :disabled="state.saving"
          @click="save"
        >
          {{ state.saving ? tt('Saving…') : tt('Save') }}
        </UiButton>
      </template>
      <UiButton
        v-else
        size="lg"
        variant="primary"
        @click="screen = 'main'"
      >
        {{ tt('Done') }}
      </UiButton>
    </div>
  </UiModal>
  <EnvironmentDirectoryPicker
    v-model:open="browsing"
    :start="draft?.folder ?? ''"
    @pick="addFolder"
  />
</template>
