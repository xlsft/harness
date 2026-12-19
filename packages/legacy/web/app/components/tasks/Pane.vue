<script setup lang="ts">
import { errorText } from '~/lib/error'
import { activityIcons } from '~/lib/panes/activity'
import { sessionActivity } from '~/lib/session/activity'
import { ref, watch } from 'vue'
import type { PanelControls } from '~~/modules/ui/types'
// Background tasks pane (docs/design/ui/TasksPane.dc.html), on real session data: running tasks are
// cards (the first one open, each toggles with its chevron), finished runs are rows with ✓ / ✕.
import { usePanes } from '~/composables/panes/usePanes'
import type { SessionState, TaskVM, WorkflowAgentVM, WorkflowVM } from '~/lib/session/types'
import { taskGraphCounts, taskNodeLine } from '~/lib/session/teamwork'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()

const { openPane } = usePanes()
const store = useTasksStore()
const now = useNow()
const clearedWorkflows = ref<Set<string>>(new Set())

const TASK_GRAPH_COLORS: Record<string, string> = {
  failed: 'text-bad',
  in_progress: 'text-accent',
  done: 'text-ok'
}

const state = ref<{ sending?: string, error?: string, failed?: string }>({})
const methods = {
  async sendOutput(task: TaskVM) {
    if (state.value.sending) return
    state.value = { sending: task.id }
    const request = state.value
    try {
      await store.sendOutput(props.session.meta.id, task.id)
    } catch (cause) {
      request.failed = task.id
      request.error = errorText(cause)
    } finally {
      request.sending = undefined
    }
  },
  clearFinishedWorkflows() {
    for (const { workflow } of workflows.value) {
      if (workflow.state !== 'running') clearedWorkflows.value.add(workflow.id)
    }
  },
  // Agents without a declared phase come first, then all declared phases in order.
  resolvePhaseGroups(workflow: WorkflowVM) {
    const phases = new Map<string, WorkflowAgentVM[]>(workflow.phases.map(title => [title, []]))
    const unassigned: WorkflowAgentVM[] = []
    for (const agent of workflow.agents) {
      const group = phases.get(agent.phase) ?? unassigned
      group.push(agent)
    }
    const groups = workflow.phases.map(title => ({ title, agents: phases.get(title)! }))
    if (unassigned.length) groups.unshift({ title: '', agents: unassigned })
    return groups
  },

  // The live state of a run's agent, when its own event is newer.
  resolveAgentState(a: WorkflowAgentVM) {
    return a.cached ? 'cached' : (props.session.subagents[a.agentId]?.state ?? a.state)
  },

  resolveWorkflowLine(w: WorkflowVM) {
    return [w.state === 'running' ? w.currentPhase : w.state, `${w.agents.length} agents`].filter(Boolean).join(' · ')
  },

  resolveHome(path: string) {
    return path.replace(/^\/(?:Users|home)\/[^/]+/, '~')
  },

  resolveMeta(t: TaskVM) {
    if (t.state !== 'running') return [methods.resolveHome(props.session.meta.cwd), t.outputPath].filter(Boolean).join(' · ')
    return [methods.resolveHome(props.session.meta.cwd), t.started?.pid && `pid ${t.started.pid}`, sessionActivity.resolvePort(t)].filter(Boolean).join(' · ')
  },

  resolveTail(t: TaskVM) {
    return t.tail.replace(/\n+$/, '').split('\n').slice(-8).join('\n')
  },

  // 0.4s · 1.2s · 4s · 48s · 1m 12s
  formatDurationMs(ms: number) {
    if (ms < 10_000 && ms % 1000 !== 0) return `${(ms / 1000).toFixed(1)}s`
    return formatDuration(ms)
  }
}

const tasks = computed<TaskVM[]>(() => sessionActivity.resolveTasks(props.session))
const graph = computed(() => taskGraphCounts(props.session.taskGraph))
const workflows = computed(() => props.session.workflowOrder
  .map(id => props.session.workflows[id])
  .filter((w): w is WorkflowVM => !!w && (w.state === 'running' || !clearedWorkflows.value.has(w.id)))
  .map(workflow => ({ workflow, groups: methods.resolvePhaseGroups(workflow) })))

watch(() => props.session.meta.id, () => {
  clearedWorkflows.value.clear()
  state.value = {}
})
</script>

<template>
  <UiActivityPanel
    :key="session.meta.id"
    :controls="controls"
    :title="tt('Background tasks')"
    :empty="{
      icon: 'term',
      title: tt('No background tasks'),
      description: tt('Dev servers, watchers, long test runs, monitors and workflows the agent starts in the background show up here.')
    }"
    :items="tasks"
    :is-running="sessionActivity.isRunning"
    :stop-label="tt('Stop')"
    multiple
    @clear="methods.clearFinishedWorkflows"
    @stop="store.stopTask(session.meta.id, $event.id)"
  >
    <template
      v-if="workflows.length"
      #before
    >
      <div class="px-[2px] pt-[2px] pb-1 text-[12px] text-muted">
        {{ tt('Workflows') }} <span class="text-strong">{{ workflows.length }}</span>
      </div>
      <div
        v-for="{ workflow: w, groups } in workflows"
        :key="w.id"
        class="shrink-0 border border-line bg-surface"
      >
        <div class="flex h-[38px] items-center gap-[9px] pr-2 pl-2.5 text-[12.5px]">
          <UiIcon
            v-bind="activityIcons.work[w.state]"
            :size="13"
          />
          <span class="min-w-0 flex-1 truncate text-strong">{{ w.name }}</span>
          <span class="text-[11.5px] whitespace-nowrap text-muted">{{ methods.resolveWorkflowLine(w) }}</span>
          <UiIconButton
            v-if="w.state === 'running'"
            variant="outline"
            :size="24"
            :icon-size="12"
            icon="stop"
            :label="tt('Stop')"
            @click="store.stopWorkflow(session.meta.id, w.id)"
          />
        </div>
        <div class="flex flex-col gap-1 border-t border-line px-2.5 pt-2 pb-2.5 text-[11.5px]">
          <span class="text-muted select-text">{{ w.description }}</span>
          <span
            v-if="w.error"
            class="whitespace-pre-wrap text-bad select-text"
          >{{ w.error }}</span>
          <template
            v-for="g in groups"
            :key="g.title"
          >
            <span
              v-if="g.title"
              :class="g.title === w.currentPhase && w.state === 'running' ? 'text-strong' : 'text-toned'"
            >{{ g.title }}</span>
            <span
              v-for="(a, i) in g.agents"
              :key="i"
              class="flex items-center gap-1.5 pl-2.5 text-muted"
            >
              <span class="min-w-0 flex-1 truncate">{{ a.label }}</span>
              <span class="whitespace-nowrap">{{ methods.resolveAgentState(a) }}</span>
            </span>
          </template>
          <pre
            v-if="w.log.length"
            class="m-0 border border-muted bg-default px-2 py-1.5 text-[11.5px] leading-[1.6] whitespace-pre-wrap text-muted"
          >{{ w.log.slice(-8).join('\n') }}</pre>
        </div>
      </div>
    </template>
    <template #summary="{ item: t, running }">
      <UiIcon
        v-bind="activityIcons.work[t.state]"
        :size="13"
      />
      <span
        class="min-w-0 flex-1 truncate select-text"
        :class="running ? 'text-strong' : 'text-toned'"
      >{{ t.command }}</span>
      <span
        v-if="t.state === 'failed'"
        class="text-[11px] whitespace-nowrap text-bad"
      >{{ tt('exit {0}', [t.exitCode]) }}</span>
      <span
        v-else-if="t.state === 'stopped'"
        class="text-[11px] whitespace-nowrap text-muted"
      >{{ tt('stopped') }}</span>
      <span class="text-[11.5px] whitespace-nowrap text-muted">{{ running ? formatDuration(now - t.startedAt) : methods.formatDurationMs(t.durationMs) }}</span>
    </template>
    <template #default="{ item: t, open, running }">
      <div
        v-if="open"
        class="flex flex-col gap-1.5 border-t pt-2 pr-2.5 pb-2.5 pl-[31px] text-[11.5px]"
        :class="running ? 'border-line' : 'border-muted'"
      >
        <span class="text-muted">{{ methods.resolveMeta(t) }}</span>
        <pre
          v-if="t.tail"
          class="m-0 border border-muted bg-default px-2 py-1.5 text-[11.5px] leading-[1.6] whitespace-pre-wrap text-muted"
        >{{ methods.resolveTail(t) }}</pre>
        <div
          v-if="running"
          class="flex gap-1.5"
        >
          <UiButton @click="openPane('terminal')">
            {{ tt('Open in terminal') }}
          </UiButton>
          <UiButton
            v-if="t.tail.trim()"
            :disabled="!!state.sending"
            @click="methods.sendOutput(t)"
          >
            {{ state.sending === t.id ? tt('Loading') : tt('Send output to chat') }}
          </UiButton>
        </div>
        <span
          v-if="state.failed === t.id"
          role="alert"
          class="text-bad"
        >{{ tt('Could not send the message') }} · {{ state.error }}</span>
      </div>
    </template>
    <template
      v-if="graph.total"
      #afterRunning
    >
      <div
        data-task-graph
        class="flex flex-col gap-1 px-3 py-2 text-[12px]"
      >
        <span class="text-[11.5px] font-medium text-muted">{{ tt('Task graph · {0} of {1} done', [graph.done, graph.total]) }}</span>
        <div
          v-for="t in session.taskGraph"
          :key="t.id"
          class="flex items-baseline gap-2"
          :class="(t.status === 'done' || t.status === 'cancelled') && 'opacity-60'"
        >
          <span class="shrink-0 text-[11px] text-muted select-all">{{ t.id }}</span>
          <span
            class="min-w-0 flex-1 truncate text-toned"
            :title="t.note || t.description"
          >{{ t.title }}</span>
          <span
            class="shrink-0 text-[11px]"
            :class="TASK_GRAPH_COLORS[t.status] ?? 'text-muted'"
          >{{ taskNodeLine(t) }}</span>
        </div>
      </div>
    </template>
  </UiActivityPanel>
</template>
