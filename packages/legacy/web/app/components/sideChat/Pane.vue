<script setup lang="ts">
import { useTabMenu } from '~/composables/navigation/useTabMenu'
import { useCopyText } from '~/composables/platform/useCopyText'
import type { PanelControls } from '~~/modules/ui/types'
import { useSideChat } from '~/composables/sidechat/useSideChat'
import type { EffortName, SessionState } from '~/lib/session/types'
import type { SideChatMessage } from '~/lib/sidechat/types'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()

const copyText = useCopyText()
const {
  ctl, chat, streaming, remote, workspaceTabs, sideInput, inputText,
  send, closeChat, modelId, model, efforts, effort
} = useSideChat(() => props.session)

const EMPTY = {
  title: tt('No messages yet'),
  body: 'A side chat sees this session but never changes it: no files, no tools, nothing added to the main thread.'
}

const modelOpen = ref(false)
const effortOpen = ref(false)

function pickModel(id: string) {
  modelOpen.value = false
  return ctl.value?.setModel(id)
}

function meta(m: SideChatMessage) {
  const parts = [m.model]
  if (m.usage) parts.push(`${formatTokens(m.usage.inputTokens + m.usage.cacheReadInputTokens + m.usage.cacheCreationInputTokens + m.usage.outputTokens)} tok`)
  return parts.filter(Boolean).join(' · ')
}

const thread = ref<HTMLElement | null>(null)
watch(() => chat.value?.messages.map(m => m.text.length).join(), () => {
  nextTick(() => {
    if (thread.value) thread.value.scrollTop = thread.value.scrollHeight
  })
})
const tabMenu = useTabMenu(workspaceTabs, closeChat)
</script>

<template>
  <UiPanel
    :label="tt('Side chat')"
    :controls="controls"
    :close-label="tt('Close side chat')"
    :add-label="!remote ? tt('New side chat') : undefined"
    @add="ctl?.newChat()"
  >
    <template #tabs>
      <UiTabs
        :model-value="ctl?.selectedId"
        :label="tt('Side chats')"
        :tabs="tabMenu.tabs.value"
        variant="workspace"
        @context="tabMenu.context"
        @update:model-value="ctl?.select($event)"
        @close="closeChat"
      >
        <template #leading>
          <UiIcon
            name="chat"
            :size="13"
          />
        </template>
      </UiTabs>
    </template>

    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <UiEmpty
        v-if="remote"
        variant="panel"
        :title="tt('Side chats run on the session\'s machine')"
        :description="tt('This session belongs to another machine. Open a side chat from that machine\'s app.')"
      />

      <div
        v-else-if="ctl?.loading && !ctl.chats.length"
        class="flex flex-1 items-center justify-center"
      >
        <span class="text-[12px] text-muted">{{ tt('Loading side chats…') }}</span>
      </div>

      <UiEmpty
        v-else-if="!chat?.messages.length"
        variant="panel"
        :title="EMPTY.title"
        :description="EMPTY.body"
      />

      <div
        v-else
        ref="thread"
        class="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 py-[18px] text-[13px] leading-[1.6]"
      >
        <template
          v-for="m in chat.messages"
          :key="m.id"
        >
          <div
            v-if="m.role === 'user'"
            class="flex max-w-[85%] flex-col gap-1.5 self-end border border-line bg-hover px-[11px] py-2 whitespace-pre-wrap text-strong select-text"
          >
            <span
              v-if="m.quote"
              class="border-l-2 border-line-strong pl-[9px] text-[12px] text-muted"
            >{{ m.quote }}</span>
            <span>{{ m.text }}</span>
          </div>
          <div
            v-else
            class="flex flex-col gap-2 text-toned"
          >
            <MarkdownBlock
              v-if="m.text || m.id === chat.streamingId"
              chat
              :text="m.text"
              :streaming="m.id === chat.streamingId"
            />
            <span
              v-if="m.error"
              class="text-[12px] text-bad select-text"
            >{{ tt('The answer failed: {0}', [m.error]) }}</span>
            <span
              v-else-if="m.stopped"
              class="text-[11px] text-muted"
            >{{ tt('Stopped') }}</span>
            <div
              v-if="m.id !== chat.streamingId && m.text"
              class="flex items-center gap-1 text-[11px] text-muted"
            >
              <button
                type="button"
                class="px-1.5 py-[2px] text-[11px] text-muted hover:text-strong"
                @click="copyText(m.text)"
              >
                {{ tt('Copy') }}
              </button>
              <span class="flex-1" />{{ meta(m) }}
            </div>
          </div>
        </template>
      </div>
    </div>

    <div
      v-if="!remote"
      class="flex shrink-0 flex-col gap-1.5 px-3 pt-2.5 pb-3"
    >
      <UiNotice
        v-if="chat?.error || ctl?.error"
        variant="error"
        appearance="plain"
      >
        {{ chat?.error || ctl?.error }}
      </UiNotice>
      <div
        class="border bg-surface"
        :class="inputText.trim() ? 'border-accent' : 'border-line-strong'"
      >
        <div
          v-if="chat?.quote"
          class="mx-2 mt-2 flex items-start gap-2 border-l-2 border-accent bg-hover px-2 py-1.5 text-[12px] text-muted"
        >
          <UiIcon
            name="quote"
            :size="13"
            class="mt-[2px] text-accent"
          />
          <span class="flex-1 leading-[1.5]">{{ chat.quote }}</span>
          <button
            type="button"
            :aria-label="tt('Remove quote')"
            class="mt-[3px] text-muted hover:text-strong"
            @click="chat.quote = ''"
          >
            <UiIcon
              name="close"
              :size="11"
            />
          </button>
        </div>
        <div class="flex min-h-[42px] items-center gap-2 pr-2 pl-3">
          <input
            ref="sideInput"
            v-model="inputText"
            type="text"
            :disabled="streaming || ctl?.creatingFirst"
            :placeholder="streaming ? tt('Answering…') : tt('Ask a quick question')"
            :aria-label="tt('Ask a quick question')"
            class="min-w-0 flex-1 bg-transparent text-[13px] text-strong outline-none placeholder:text-muted"
            @keydown.enter.prevent="send"
          >
          <button
            v-if="streaming"
            type="button"
            :aria-label="tt('Stop')"
            :title="tt('Stop')"
            class="flex size-[26px] items-center justify-center bg-strong"
            @click="ctl?.stop()"
          >
            <span class="size-[9px] bg-ground" />
          </button>
          <button
            v-else
            type="button"
            :disabled="ctl?.creatingFirst"
            :aria-label="tt('Send')"
            :title="tt('Send')"
            class="flex size-[26px] items-center justify-center"
            :class="inputText.trim() ? 'bg-accent text-on-accent' : 'bg-raised text-disabled'"
            @click="send"
          >
            <UiIcon
              name="enter"
              :size="14"
            />
          </button>
        </div>
      </div>
      <div class="flex min-w-0 items-center gap-0.5 text-[11px] whitespace-nowrap text-muted">
        <span class="min-w-0 flex-1 truncate">{{ tt('read-only · sees the main session') }}</span>

        <UiMenu
          v-model:open="modelOpen"
          size="xxl"
          side="top"
          :label="tt('Side chat model')"
        >
          <template #trigger>
            <button
              type="button"
              :aria-label="tt('Side chat model')"
              class="flex min-w-0 items-center gap-1 border border-transparent px-1.5 py-0.5 text-[11px] text-muted aria-expanded:border-accent"
            >
              <span class="truncate text-strong">{{ modelId }}</span>
              <span
                v-if="model?.provider"
                class="max-sm:hidden"
              >· {{ model.provider.toLowerCase().replace(' · local', '') }}</span>
              <UiIcon
                name="down"
                :size="11"
              />
            </button>
          </template>
          <ComposerModels
            :selected="modelId"
            :scope="{ kind: 'server' }"
            @pick="pickModel"
          />
        </UiMenu>

        <ComposerEffort
          v-if="effort && efforts.length"
          v-model:open="effortOpen"
          compact
          :label="tt('Side chat effort')"
          :value="effort"
          :levels="harnessEffortLevels(efforts)"
          :recommended="model?.defaultEffort"
          @pick="ctl?.setEffort($event as EffortName)"
        />
      </div>
    </div>
  </UiPanel>
</template>
