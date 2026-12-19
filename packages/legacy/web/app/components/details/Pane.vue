<script setup lang="ts">
import { basename } from '~/utils/format'
import { useSessionDetails } from '~/composables/session/useSessionDetails'
import { useSessionMenus } from '~/composables/session/useSessionMenus'
import type { SessionState } from '~/lib/session/types'

const props = defineProps<{ session: SessionState }>()
const now = useNow()
const { outputs, activity, controls, pending, update, showAutoFix } = useSessionDetails(() => props.session)
const pr = computed(() => props.session.meta.pullRequest)
const creatingPr = ref<boolean>(false)
const repoName = computed(() => basename(props.session.meta.repo || props.session.meta.cwd))
const cwdParent = computed(() => props.session.meta.cwd.replace(/\/[^/]+$/, ''))
// Started without a folder: its private directory is shown as "No folder", without repository rows. Its
// environment is per-session on the client; editing it is not offered here.
const noFolder = computed(() => props.session.meta.noFolder)
const device = computed<string>(() => props.session.meta.remote
  ? tt('remote · {0}', [props.session.meta.deviceName || tt('another machine')])
  : tt('local · {0}', [props.session.meta.deviceName || tt('this machine')]))

const editing = ref<boolean>(false)
const { show } = useShow()
const { openPane } = usePanes()
const { assigning, recent, assign, browsing, choose, changeDisabled, branch, folderMenu, branchMenu, relayMenu } = useSessionMenus(() => props.session.meta)
</script>

<template>
  <aside
    :aria-label="tt('Session details')"
    class="flex h-full min-w-0 flex-col overflow-x-hidden overflow-y-auto bg-default whitespace-nowrap"
  >
    <DetailsSection
      :title="tt('Environment')"
      handle
    >
      <template #actions>
        <UiIconButton
          v-if="!session.meta.remote && !noFolder"
          icon="settings"
          :label="tt('Edit environment')"
          :size="26"
          :icon-size="13"
          class="-my-1"
          @click="editing = true"
        />
      </template>
      <div class="nav-row">
        <UiIcon name="monitor" />
        <span class="min-w-0 truncate">{{ device }}</span>
        <span
          v-if="session.meta.remote && session.meta.deviceOnline !== null"
          class="shrink-0 text-[11px]"
          :class="session.meta.deviceOnline ? 'text-ok' : 'text-muted'"
        >· {{ session.meta.deviceOnline ? 'online' : 'offline' }}</span>
      </div>
      <!-- No folder yet: pick one, as on the new-session screen (the session moves there) -->
      <div
        v-if="noFolder && session.meta.unsupported.includes('move_folder')"
        class="nav-row"
      >
        <UiIcon name="chat" /><span class="min-w-0 flex-1 truncate">{{ tt('No folder') }}</span>
      </div>
      <EnvironmentFolderMenu
        v-else-if="noFolder && !session.meta.remote"
        v-model:open="assigning"
        :folders="recent"
        @select="assign"
        @browse="assign()"
      >
        <button
          type="button"
          aria-haspopup="menu"
          :aria-expanded="assigning"
          class="nav-row -mx-[9px] w-[calc(100%+18px)] px-[9px] text-left hover:bg-hover"
          :disabled="changeDisabled"
        >
          <UiIcon name="chat" /><span class="min-w-0 flex-1 truncate">{{ tt('No folder') }}</span><span class="text-[11px] text-muted">{{ tt('Choose…') }}</span>
        </button>
      </EnvironmentFolderMenu>
      <PageRowMenu
        v-else
        :items="folderMenu"
        :label="tt('Folder')"
      >
        <button
          type="button"
          class="nav-row -mx-[9px] w-[calc(100%+18px)] px-[9px] text-left hover:bg-hover"
        >
          <template v-if="noFolder">
            <UiIcon name="chat" /><span class="min-w-0 truncate">{{ tt('No folder') }}</span>
          </template>
          <template v-else>
            <UiIcon name="folder" /><span class="shrink-0">{{ repoName }}</span><span class="min-w-0 truncate text-[11px] text-muted">· {{ cwdParent }}</span>
          </template>
        </button>
      </PageRowMenu>
      <PageRowMenu
        v-if="branchMenu.length"
        :items="branchMenu"
        :label="tt('Branch')"
      >
        <button
          type="button"
          class="nav-row -mx-[9px] w-[calc(100%+18px)] px-[9px] text-left hover:bg-hover"
        >
          <UiIcon name="branch" /><span class="min-w-0 truncate">{{ branch }}</span>
        </button>
      </PageRowMenu>
      <div
        v-if="session.meta.worktree"
        class="nav-row"
        :title="session.meta.worktree.path"
      >
        <UiIcon name="diff" /><span class="min-w-0 truncate">{{ tt('Worktree') }}</span><span class="min-w-0 truncate text-[11px] text-muted">{{ tt('from {0}', [session.meta.worktree.baseRef]) }}</span>
      </div>
      <div
        v-for="control in controls"
        :key="control.key"
        class="nav-row"
        :title="control.title"
      >
        <UiIcon :name="control.icon" />
        <span class="min-w-0 flex-1 truncate">{{ control.label }}</span>
        <PageRowMenu
          v-if="control.key === 'relay' && relayMenu.length"
          :items="relayMenu"
          :label="control.label"
          align="end"
        >
          <UiIconButton
            icon="more"
            :label="tt('Remote control actions')"
            :size="26"
            :icon-size="13"
          />
        </PageRowMenu>
        <UTooltip
          :text="control.locked"
          :disabled="!control.locked"
          :delay-duration="300"
          :content="{ side: 'bottom', sideOffset: 4 }"
        >
          <span class="flex">
            <UiToggle
              :model-value="control.value"
              :label="control.label"
              :disabled="!!control.locked || pending.has(control.key)"
              @update:model-value="update(control, $event)"
            />
          </span>
        </UTooltip>
      </div>
    </DetailsSection>

    <DetailsContext :session="session" />

    <DetailsSection
      v-if="outputs.length"
      :title="tt('Outputs')"
    >
      <button
        v-for="path in outputs"
        :key="path"
        type="button"
        :title="path"
        class="nav-row w-full hover:bg-hover"
        @click="show({ kind: 'file', path, lineStart: 0, lineEnd: 0 })"
      >
        <UiIcon name="file" />
        <span class="truncate">{{ outputs.some(other => other !== path && basename(other) === basename(path)) ? path : basename(path) }}</span>
      </button>
    </DetailsSection>

    <DetailsSection :title="tt('Changes')">
      <div class="flex items-center gap-[9px] text-[12.5px]">
        <button
          type="button"
          :title="tt('Open changes')"
          class="-mx-[9px] flex items-center gap-[9px] px-[9px] py-1 hover:bg-hover"
          @click="openPane('diff')"
        >
          <UiIcon name="pull-request" />
          <span class="text-ok">+{{ formatCount(session.meta.additions) }}</span><span class="text-bad">−{{ formatCount(session.meta.deletions) }}</span>
        </button>
        <span class="flex-1" />
        <AppExternalLink
          v-if="pr"
          as="button"
          class="min-w-0 shrink-0 truncate border border-default px-2.5 py-1 text-[11.5px] text-strong hover:bg-hover"
          :title="prDetails(pr)"
          :href="pr.url"
        >
          {{ tt('PR {0}', [pr.number]) }} <span :class="prChip(pr).cls">{{ prChip(pr).text }}</span>
        </AppExternalLink>
        <button
          v-else-if="showAutoFix"
          type="button"
          class="shrink-0 border border-default px-2.5 py-1 text-[11.5px] text-strong hover:bg-hover"
          @click="creatingPr = true"
        >
          {{ tt('Create PR') }}
        </button>
      </div>
    </DetailsSection>

    <DetailsSection
      v-for="{ capability, title, icon, duration, running, finished } in activity"
      :key="capability"
      :title="title"
    >
      <template #actions>
        <span class="shrink-0 pl-2 text-[10.5px] text-muted">{{ tt('{0} running', [running.length]) }}</span>
      </template>
      <div
        v-for="item in running"
        :key="item.id"
        class="nav-row"
      >
        <UiIcon
          :name="icon"
          :class="capability === 'sub_sessions' && 'text-accent'"
        />
        <span class="truncate">{{ item.label }}</span>
        <span class="flex-1" />
        <span
          class="text-[10.5px]"
          :class="item.port ? 'text-ok' : 'text-muted'"
        >{{ item.port || duration(now - item.startedAt) }}</span>
      </div>
      <div class="nav-row text-muted">
        <UiIcon name="check" />{{ tt('{0} finished', [finished]) }}
      </div>
    </DetailsSection>
    <EnvironmentModal
      v-model:open="editing"
      :session="session"
    />
    <DiffPullRequest
      v-model:open="creatingPr"
      :session-id="session.meta.id"
    />
    <EnvironmentDirectoryPicker
      v-model:open="browsing"
      :start="session.meta.cwd"
      @pick="choose"
    />
  </aside>
</template>
