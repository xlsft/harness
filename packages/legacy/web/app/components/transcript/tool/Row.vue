<script setup lang="ts">
import { workMenu } from '~/composables/files/useWorkMenu'
import TranscriptToolDescription from './Description.vue'
// One tool call as a collapsed row that expands into its full card (ToolGroup, ToolCluster).
import { useToolHeader } from '~/composables/transcript/useToolHeader'
import type { ToolItem } from '~/lib/session/types'

const props = defineProps<{ tool: ToolItem, sessionId: string, first?: boolean }>()
const { agent, edit, isBash, label, meta, canBackground, pending, toBackground } = useToolHeader(props, true)
const open = ref<boolean>(false)
</script>

<template>
  <div
    class="flex items-center gap-[9px] pr-3 text-[12.5px] text-muted hover:bg-hover"
    :class="first ? '' : 'border-t border-default'"
    @contextmenu="workMenu.tool($event, [tool])"
  >
    <button
      type="button"
      class="flex min-w-0 flex-1 items-center gap-[9px] py-[7px] pl-3 text-left"
      :aria-expanded="open"
      @click="open = !open"
    >
      <UiIcon
        :name="agent ? 'agent' : toolIcon(tool)"
        :spin="tool.status === 'running' && !agent"
      />
      <span :class="{ 'h-shimmer': tool.status === 'running' }">{{ tool.name === 'Task' ? tt('Agent') : tool.name }}</span>
      <TranscriptToolDescription
        :class="{ 'text-strong': !isBash }"
        :text="isBash ? label.text : toolLabel(tool)"
        :verb="isBash ? label.verb : undefined"
        :failed="tool.status === 'error'"
        :running="tool.status === 'running'"
      />
    </button>
    <UiButton
      v-if="canBackground"
      :disabled="pending"
      :title="tt('Keep it running as a background task and let the agent go on')"
      @click.stop="toBackground"
    >
      {{ tt('Run in background') }}
    </UiButton>
    <span
      v-if="meta.cls === 'diff'"
      class="shrink-0 text-[10px]"
    >
      <span class="text-ok">{{ meta.text.split(' ')[0] }}</span> <span class="text-bad">{{ meta.text.split(' ')[1] }}</span>
    </span>
    <span
      v-else
      class="shrink-0"
      :class="[meta.cls, meta.cls ? 'text-[10.5px]' : 'text-[10px]']"
    >{{ meta.text }}</span>
  </div>
  <div
    v-if="open"
    class="border-t border-default empty:hidden"
    :class="(edit || agent) && 'p-2'"
  >
    <TranscriptToolCall
      :tool="tool"
      :session-id="sessionId"
      headless
    />
  </div>
</template>
