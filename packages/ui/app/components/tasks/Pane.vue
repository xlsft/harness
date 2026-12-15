<script setup lang="ts">
import { ref, watch } from 'vue'
import type { IconName } from '~~/modules/ui/utils/icons'
import type { PanelControls } from '~~/modules/ui/types'
// Background tasks pane (docs/design/ui/TasksPane.dc.html), on real session data: running tasks are
// cards (the first one open, each toggles with its chevron), finished runs are rows with ✓ / ✕.
import { usePanes } from '~/composables/panes/usePanes'
import type { SessionState, TaskVM, WorkflowAgentVM, WorkflowVM } from '~/lib/session/types'
import { taskPid } from '~/lib/fixtures/tasks'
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

const methods = {
  clearFinishedWorkflows() {
    for (const workflow of workflows.value) {
      if (workflow.state !== 'running') clearedWorkflows.value.add(workflow.id)
    }
  },
  resolveIcon(work: TaskVM | WorkflowVM): IconName {
    if (work.state === 'running') return 'loading'
    return work.state === 'done' || work.state === 'finished' ? 'check' : 'x'
  },
  resolveColor(work: TaskVM | WorkflowVM) {
    if (work.state === 'running') return 'text-accent'
    if (work.state === 'done' || work.state === 'finished') return 'text-ok'
    return work.state === 'failed' ? 'text-bad' : 'text-muted'
  },
  // A run's agents by phase: its phases in order, then agents named no phase.
  resolvePhaseGroups(w: WorkflowVM) {
    const groups = w.phases.map(title => ({ title, agents: w.agents.filter(a => a.phase === title) }))
    const rest = w.agents.filter(a => !w.phases.includes(a.phase))
    return rest.length ? [{ title: '', agents: rest }, ...groups] : groups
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
    const port = t.tail.match(/localhost:(\d+)/)?.[1]
    return [methods.resolveHome(props.session.meta.cwd), `pid ${taskPid(t.id)}`, port ? `:${port}` : ''].filter(Boolean).join(' · ')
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

const tasks = computed<TaskVM[]>(() => props.session.taskOrder.map(id => props.session.tasks[id]).filter((t): t is TaskVM => !!t))
const workflows = computed<WorkflowVM[]>(() => props.session.workflowOrder
  .map(id => props.session.workflows[id])
  .filter((w): w is WorkflowVM => !!w && (w.state === 'running' || !clearedWorkflows.value.has(w.id))))

watch(() => props.session.meta.id, () => clearedWorkflows.value.clear())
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
    :is-running="task => task.state === 'running'"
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
        v-for="w in workflows"
        :key="w.id"
        class="shrink-0 border border-line bg-surface"
      >
        <div class="flex h-[38px] items-center gap-[9px] pr-2 pl-2.5 text-[12.5px]">
          <UiIcon
            :name="methods.resolveIcon(w)"
            :size="13"
            :spin="w.state === 'running'"
            :class="methods.resolveColor(w)"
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
          <span class="text-muted">{{ w.description }}</span>
          <span
            v-if="w.error"
            class="whitespace-pre-wrap text-bad"
          >{{ w.error }}</span>
          <template
            v-for="g in methods.resolvePhaseGroups(w)"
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
        :name="methods.resolveIcon(t)"
        :size="13"
        :spin="running"
        :class="methods.resolveColor(t)"
      />
      <span
        class="min-w-0 flex-1 truncate"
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
          <UiButton>
            {{ tt('Send output to chat') }}
          </UiButton>
        </div>
      </div>
    </template>
    <template
      v-if="session.taskGraph.length"
      #afterRunning
    >
      <div
        data-task-graph
        class="flex flex-col gap-1 px-3 py-2 text-[12px]"
      >
        <span class="text-[11.5px] font-medium text-muted">{{ tt('Task graph · {0} of {1} done', [taskGraphCounts(session.taskGraph).done, taskGraphCounts(session.taskGraph).total]) }}</span>
        <div
          v-for="t in session.taskGraph"
          :key="t.id"
          class="flex items-baseline gap-2"
          :class="(t.status === 'done' || t.status === 'cancelled') && 'opacity-60'"
        >
          <span class="shrink-0 text-[11px] text-muted">{{ t.id }}</span>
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
