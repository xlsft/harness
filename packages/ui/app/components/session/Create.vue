<script setup lang="ts">
import { useSessionDraft } from '~/composables/session/useSessionDraft'
import { workStateText } from '~/lib/hosts/types'

const menu = ref<'' | 'env' | 'env-centre' | 'folder'>('')
const { folder, options, prompt, launch, destination, forkOf, choose, browse, pickHost, start, startInPlace } = useSessionDraft(closeMenu)
const { cwd, folders, branches, current, baseRef, fromPr, suggest, browsing } = folder
const { engine, mode, worktree, acpMode, noWorktree, controls } = options
const { box, text, files, fromLink } = prompt
const { busy, error, worktreeFailed, waitingWork, cancelWaiting } = launch
const { hosts, host, draft: checkout, cloud, hostName, landingOptions } = destination

function closeMenu() {
  menu.value = ''
}

const environmentMenu = computed(() => ({
  agentHosts: hosts.value,
  current: host.value,
  remote: !forkOf.value,
  onPick: pickHost,
  onRemote: openRemote,
  onClose: closeMenu
}))

// What the client finds for the chosen folder. An agent's own commands are known once its session runs.
const commands = useSlashMenu(() => engine.value ? null : { cwd: cwd.value }, () => text.value)

// Start on a machine: the session runs on another of the user's machines (phone dispatch).
const remoteOpen = ref(false)
// Opened from the environment menu: wait until the menu has closed and given focus back, or the dialog takes that as a
// click outside and closes at once.
function openRemote() {
  closeMenu()
  setTimeout(() => {
    remoteOpen.value = true
  }, 150)
}
async function startedRemote(id: string) {
  remoteOpen.value = false
  await launch.openRemote(id)
}

const CHIP = 'flex shrink-0 items-center gap-1.5 px-2 py-1 text-[11.5px] whitespace-nowrap hover:bg-hover hover:text-toned'
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <PageHeader
      bordered
      navigation="none"
    >
      <h1
        data-tauri-drag-region
        class="m-0 flex-1 truncate text-[13.5px] font-semibold text-strong"
      >
        {{ forkOf ? tt('Continue here') : tt('New session') }}
      </h1>
    </PageHeader>

    <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-5">
      <div
        v-if="forkOf"
        class="flex w-full max-w-[440px] items-center gap-2.5 border border-accented bg-surface px-3 py-2 text-[12.5px]"
      >
        <UiIcon
          name="branch"
          :size="14"
          class="shrink-0 text-muted"
        />
        <span class="min-w-0 flex-1 truncate text-strong">{{ forkOf.meta.title }}</span>
        <span class="shrink-0 text-[11px] text-muted">{{ tt('from {0}', [forkOf.meta.deviceName || 'another machine']) }}</span>
      </div>
      <div
        v-if="host"
        class="flex w-full max-w-[440px] flex-col gap-2 border border-accented bg-surface p-3 text-[12.5px]"
      >
        <label class="flex flex-col gap-1 text-muted">
          {{ tt('Repository on {0}', [hostName]) }}
          <UiInput
            v-model="checkout.repositoryKey"
            size="regular"
            placeholder="github.com/owner/repository"
          />
        </label>
        <label class="flex flex-col gap-1 text-muted">
          {{ tt('Starting from') }}
          <UiInput
            v-model="checkout.baseRef"
            size="regular"
            placeholder="the default branch"
          />
        </label>
        <label class="flex flex-col gap-1 text-muted">
          {{ tt('The work lands as') }}
          <UiSelect
            v-model="checkout.landing"
            :options="landingOptions"
            :aria-label="tt('The work lands as')"
          />
        </label>
        <span
          v-if="!cloud"
          class="flex items-center gap-2 text-muted"
        >
          <UiToggle
            v-model="checkout.freshClone"
            :label="tt('A full copy of the repository (slower, fully separate)')"
          />
          {{ tt('A full copy of the repository (slower, fully separate)') }}
        </span>
        <div
          v-if="waitingWork"
          class="flex items-center gap-2 text-toned"
        >
          <span class="flex-1">{{ cloud ? workStateText(waitingWork) : tt('Waiting for {0} to start it…', [hostName]) }}</span>
          <UiButton
            size="sm"
            @click="cancelWaiting"
          >
            {{ tt('Cancel') }}
          </UiButton>
        </div>
        <button
          type="button"
          class="self-start text-toned hover:text-strong"
          @click="host = ''"
        >
          {{ tt('Back to this computer') }}
        </button>
      </div>
      <div
        v-else
        class="relative w-full max-w-[440px]"
      >
        <!-- The cat sits on the card -->
        <AppMascot class="absolute right-5 bottom-full" />
        <div
          role="radiogroup"
          :aria-label="tt('Folder')"
          class="overflow-hidden border border-accented bg-surface text-[12.5px]"
        >
          <UiOption
            role="radio"
            :selected="!cwd"
            :title="tt('The session gets a private folder of its own')"
            icon="chat"
            :label="tt('No folder')"
            :value="tt('chat')"
            @click="choose('')"
          />
          <UiOption
            v-for="f in folders.slice(0, 3)"
            :key="f.path"
            role="radio"
            :selected="f.path === cwd"
            :title="f.path"
            icon="folder"
            :label="f.name"
            :value="f.gitBranch"
            @click="choose(f.path)"
          />
          <UiOption
            v-if="cwd && !folders.slice(0, 3).some(f => f.path === cwd)"
            role="radio"
            selected
            :title="cwd"
            icon="folder"
            :label="folder.name(cwd)"
          />
          <button
            type="button"
            class="flex w-full items-center gap-2.5 rounded-none border-l-2 border-transparent px-3 py-2 text-left text-toned hover:bg-raised hover:text-strong"
            @click="browse"
          >
            <UiIcon
              name="plus"
              :size="14"
              class="shrink-0 text-muted"
            />{{ tt('Choose folder…') }}
          </button>
          <UiMenu
            v-if="cwd"
            :open="menu === 'env-centre'"
            :label="tt('Environment')"
            align="start"
            size="lg"
            side="bottom"
            @update:open="menu = $event ? 'env-centre' : ''"
          >
            <template #trigger="{ open }">
              <button
                type="button"
                aria-haspopup="menu"
                :aria-expanded="open"
                class="flex w-full items-center gap-1.5 border-t border-default px-3 py-2 text-left text-toned hover:text-strong"
              >
                {{ tt('Choose environment') }}<UiIcon
                  name="down"
                  :size="11"
                />
              </button>
            </template>
            <SessionCreateEnvMenu v-bind="environmentMenu" />
          </UiMenu>
        </div>
      </div>

      <button
        v-if="cwd && !noWorktree && !host"
        type="button"
        role="switch"
        :aria-checked="worktree"
        class="flex w-full max-w-[440px] items-center gap-2.5 border px-3 py-2 text-left text-[12.5px]"
        :class="worktree ? 'border-accent bg-raised' : 'border-accented bg-surface hover:bg-raised'"
        @click="worktree = !worktree"
      >
        <UiIcon
          :name="worktree ? 'checkbox-checked' : 'checkbox'"
          :size="14"
          :class="worktree ? 'text-accent' : 'text-muted'"
        />
        <span class="text-strong">{{ worktree ? tt('Worktree') : tt('Work in a worktree') }}</span>
        <span class="min-w-0 truncate text-muted">{{ worktree ? (fromPr.trim() ? tt('on a new branch from pull request {0}', [fromPr.trim()]) : tt('on a new branch from {0}', [baseRef || current || 'HEAD'])) : tt('edits this folder directly') }}</span>
      </button>
      <input
        v-if="cwd && !noWorktree && worktree && !host"
        v-model="fromPr"
        type="text"
        :aria-label="tt('Pull request to start from')"
        :placeholder="tt('Pull request to start from: number or URL (optional)')"
        class="w-full max-w-[440px] border border-accented bg-surface px-3 py-2 text-[12.5px] text-strong placeholder:text-muted focus:border-accent focus:outline-none"
      >
      <SessionCreateProjectImport
        v-if="!host"
        :cwd="cwd"
      />
    </div>

    <div class="shrink-0 px-5 pb-[11px]">
      <div class="mx-auto flex max-w-[790px] flex-col gap-1.5">
        <ComposerBox
          ref="box"
          v-model:text="text"
          v-model:files="files"
          :commands="commands"
          :no-commands="engine ? 'Agent commands appear once the session starts' : undefined"
          :suggest="suggest"
          :placeholder="tt('Message agent · / commands · @ files')"
          :cwd="cwd"
          :sending="busy"
          :error="!!error"
          send-label="Start session"
          @submit="start"
          @retry="start"
        >
          <template
            v-if="error || fromLink"
            #top
          >
            <p
              v-if="error"
              class="m-0 border border-bad px-2.5 py-1.5 text-[12px] text-bad"
            >
              {{ error }}
            </p>
            <div
              v-if="worktreeFailed"
              class="flex items-center gap-2 px-2.5 py-1 text-[12px] text-muted"
            >
              <span class="min-w-0 flex-1">{{ tt('Could not create a worktree, so nothing started. The session can edit the folder itself instead.') }}</span>
              <button
                type="button"
                class="shrink-0 border border-accented px-2 py-0.5 text-toned hover:bg-hover"
                @click="startInPlace"
              >
                {{ tt('Work in the folder itself') }}
              </button>
            </div>
            <div
              v-else-if="fromLink"
              role="status"
              class="flex items-start gap-2 border border-default px-2.5 py-1.5 text-[12px] text-toned"
            >
              <span class="min-w-0 flex-1">
                {{ tt('From a link. Read the message and check the folder before you start: nothing runs until you do.') }}
                <template v-if="fromLink.folderDropped">
                  {{ tt('The link named a folder that isn\'t there, so none is chosen.') }}
                </template>
              </span>
              <button
                type="button"
                class="shrink-0 text-muted hover:text-strong"
                :aria-label="tt('Dismiss')"
                @click="fromLink = null"
              >
                <UiIcon
                  name="close"
                  :size="12"
                />
              </button>
            </div>
          </template>
          <template #bottom>
            <div class="flex min-w-0 items-center gap-1 overflow-hidden text-muted">
              <UiMenu
                :open="menu === 'env'"
                :label="tt('Environment')"
                align="start"
                size="lg"
                side="top"
                @update:open="menu = $event ? 'env' : ''"
              >
                <template #trigger="{ open }">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    :aria-expanded="open"
                    :class="[CHIP, open && 'bg-hover']"
                  >
                    <UiIcon
                      :name="cloud ? 'globe' : host ? 'box' : 'monitor'"
                      :size="12"
                    />{{ host ? hostName : tt('This computer') }}
                  </button>
                </template>
                <SessionCreateEnvMenu v-bind="environmentMenu" />
              </UiMenu>

              <EnvironmentFolderMenu
                v-if="!host"
                v-slot="{ open }"
                :open="menu === 'folder'"
                side="top"
                :folders="folders"
                :cwd="cwd"
                :branches="branches"
                :current="current"
                :base-ref="baseRef"
                :worktree="worktree"
                @update:open="menu = $event ? 'folder' : ''"
                @select="choose"
                @browse="browse"
                @branch="baseRef = $event"
              >
                <button
                  type="button"
                  aria-haspopup="menu"
                  :aria-expanded="open"
                  :title="cwd || tt('No folder: the session gets a private folder of its own')"
                  :class="[CHIP, open && 'bg-hover']"
                >
                  <UiIcon
                    :name="cwd ? 'folder' : 'chat'"
                    :size="12"
                  /><span class="max-w-[160px] truncate text-strong">{{ cwd ? folder.name(cwd) : tt('No folder') }}</span>
                </button>
              </EnvironmentFolderMenu>

              <button
                v-if="cwd && !noWorktree"
                type="button"
                role="switch"
                :aria-checked="worktree"
                :title="tt('The session works on its own copy of the repository, on a new branch, so your folder stays as it is')"
                :class="[CHIP, 'border-transparent']"
                @click="worktree = !worktree"
              >
                <UiIcon
                  :name="worktree ? 'checkbox-checked' : 'checkbox'"
                  :size="12"
                  :class="worktree && 'text-accent'"
                /><span :class="worktree && 'text-strong'">{{ tt('Worktree') }}</span>
              </button>

              <span class="flex-1" />

              <ComposerSessionControls
                v-bind="controls"
                @update:model="options.pickModel"
                @update:effort="options.pickEffort"
                @update:mode="mode = $event"
                @update:acp-mode="acpMode = $event"
              />
            </div>
          </template>
        </ComposerBox>
      </div>
    </div>

    <UModal
      v-model:open="remoteOpen"
      :ui="{ content: 'w-[440px] max-w-[calc(100vw-32px)] bg-transparent ring-0' }"
    >
      <template #content>
        <SessionCreateRemoteStart
          @close="remoteOpen = false"
          @started="startedRemote"
        />
      </template>
    </UModal>

    <EnvironmentDirectoryPicker
      v-model:open="browsing"
      :start="cwd"
      @pick="browsing && choose($event)"
    />
  </div>
</template>
