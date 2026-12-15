<script setup lang="ts">
import type { PanelControls } from '~~/modules/ui/types'
// Agents pane (docs/design/ui/AgentsPane.dc.html): the session's subagents, from the client's SubagentUpdated events.
// A running agent shows its current tool and latest steps; any agent opens to its transcript.
import AgentsHistory from './History.vue'
import type { SessionState, SubagentStep, SubagentVM } from '~/lib/session/types'
import type { IconName } from '~~/modules/ui/utils/icons'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()

const store = useTasksStore()
const now = useNow()

const STEP: Record<SubagentStep['status'], { icon: IconName, color: string, fg: string }> = {
  done: { icon: 'check', color: 'text-ok', fg: 'text-muted' },
  running: { icon: 'loading', color: 'text-accent', fg: 'text-strong' },
  waiting: { icon: 'dot', color: 'text-line-strong', fg: 'text-muted' },
  failed: { icon: 'x', color: 'text-bad', fg: 'text-toned' }
}

const methods = {
  resolveIcon(agent: SubagentVM, running: boolean): IconName {
    if (running) return 'ai'
    return agent.state === 'finished' ? 'check' : 'x'
  },
  resolveColor(agent: SubagentVM, running: boolean) {
    if (running) return 'text-accent'
    return agent.state === 'finished' ? 'text-ok' : 'text-bad'
  }
}

const agents = computed<SubagentVM[]>(() => props.session.subagentOrder.map(id => props.session.subagents[id]).filter((a): a is SubagentVM => !!a))

// A session of another machine that this client cannot drive shows what synced, read-only.
const canStop = computed<boolean>(() => !props.session.meta.remote || !!props.session.meta.remoteControllable)
</script>

<template>
  <UiActivityPanel
    :key="session.meta.id"
    :controls="controls"
    :title="tt('Agents')"
    :empty="{
      icon: 'ai',
      title: tt('No agents running'),
      description: tt('Subagents started from this session show up here with their own tasks.')
    }"
    :items="agents"
    :is-running="agent => agent.state === 'running' || agent.state === 'queued'"
    :expand-label="tt('Transcript')"
    :stop-label="canStop ? tt('Stop agent') : undefined"
    @stop="store.stopSubagent(session.meta.id, $event.id)"
  >
    <template #summary="{ item: a, running }">
      <UiIcon
        :name="methods.resolveIcon(a, running)"
        :size="13"
        :class="methods.resolveColor(a, running)"
      />
      <span
        class="min-w-0 truncate"
        :class="running ? 'text-strong' : 'flex-1 text-toned'"
      >{{ a.name }}</span>
      <template v-if="running">
        <span
          v-if="a.team"
          class="shrink-0 border border-default px-1 text-[10px] leading-[14px] text-muted"
        >{{ a.team }}</span>
        <span class="shrink-0 text-[11px] text-muted">{{ a.type }}</span>
        <span class="ml-auto text-[11px] whitespace-nowrap text-muted">{{ a.state === 'queued' ? 'queued' : a.currentTool || a.model }}</span>
      </template>
      <template v-else>
        <span
          v-if="a.state !== 'finished'"
          class="text-[11px] text-muted"
        >{{ a.state }}</span>
        <span class="text-[11px] whitespace-nowrap text-muted">{{ tt('{0} tool calls', [a.toolCalls]) }}</span>
      </template>
      <span class="text-[11.5px] whitespace-nowrap text-muted">{{ formatDuration((a.finishedAt || now) - a.startedAt) }}</span>
    </template>
    <template #default="{ item: a, open, running }">
      <div
        v-if="running && a.steps.length"
        class="flex flex-col border-t border-muted py-1.5 pr-2.5 pl-[29px]"
      >
        <div class="flex h-[22px] items-center text-[12px] text-muted">
          {{ tt('{0} tool calls', [a.toolCalls]) }}
        </div>
        <div
          v-for="s in a.steps"
          :key="s.id"
          class="flex h-[26px] items-center gap-2 border-l border-line pl-2.5 text-[12px]"
        >
          <UiIcon
            :name="STEP[s.status].icon"
            :size="12"
            :spin="s.status === 'running'"
            :class="STEP[s.status].color"
          />
          <span
            class="min-w-0 flex-1 truncate"
            :class="STEP[s.status].fg"
          >{{ s.tool }}{{ s.target ? ` ${s.target}` : '' }}</span>
        </div>
      </div>
      <AgentsHistory
        v-if="open"
        :session-id="session.meta.id"
        :agent="a"
      />
    </template>
  </UiActivityPanel>
</template>
