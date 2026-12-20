// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { create } from '@bufbuild/protobuf'
import { TaskStartedSchema } from '~/gen/harness/agent/v1/agent_pb'
import TasksPane from '~/components/tasks/Pane.vue'
import AgentsPane from '~/components/agents/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'
import UiActivityPanel from '~~/modules/ui/components/data/activity-panel/ActivityPanel.vue'
import UiIcon from '~~/modules/ui/components/element/icon/Icon.vue'
import UiEmpty from '~~/modules/ui/components/feedback/empty/Empty.vue'

vi.mock('~/composables/panes/usePanes', () => ({ usePanes: () => ({ openPane: vi.fn() }) }))

const store = { sendOutput: vi.fn(), stopSubagent: vi.fn(), stopTask: vi.fn(), stopWorkflow: vi.fn() }
const global = {
  mocks: { tt, formatDuration: String },
  components: { UiEmpty, UiActivityPanel, UiIcon },
  stubs: {
    UiPanel: { template: '<div><slot name="actions" /><slot /></div>' },
    UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' },
    AgentsHistory: { props: ['agent'], template: '<section>{{ agent.name }}</section>' },
    UiButton: { template: '<button><slot /></button>' }
  }
}

beforeEach(() => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useTasksStore', () => store)
  vi.stubGlobal('useNow', () => ref(1000))
  vi.stubGlobal('formatDuration', String)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function tasks(id: string) {
  const session = createSessionState(id)
  session.taskOrder = ['one', 'two']
  for (const task of session.taskOrder) {
    session.tasks[task] = {
      id: task, toolUseId: '', command: task, description: '', outputPath: '',
      state: task === 'one' ? 'running' : 'done', exitCode: 0, durationMs: 100, startedAt: 0, tail: task + ' output'
    }
  }
  session.workflowOrder = ['one']
  session.workflows.one = {
    id: 'one', toolUseId: '', name: 'Workflow', description: '', state: 'finished', agents: [],
    phases: [], currentPhase: '', log: [], startedAt: 0, finishedAt: 100, error: '', result: '', tokens: 0, costUsd: 0
  }
  return session
}

it('sends the selected running task once and reports a refusal', async () => {
  const wrapper = mount(TasksPane, { global, props: { session: tasks('a') } })
  store.sendOutput.mockRejectedValueOnce(new Error('offline'))
  const send = wrapper.findAll('button').find(button => button.text() === 'Send output to chat')!
  await Promise.all([send.trigger('click'), send.trigger('click')])
  expect(store.sendOutput).toHaveBeenCalledExactlyOnceWith('a', 'one')
  expect(wrapper.get('[role=alert]').text()).toContain('Could not send the message')
})

it('only presents process ids reported by the executing host', async () => {
  const session = reactive(tasks('a'))
  const wrapper = mount(TasksPane, { global, props: { session } })
  expect(wrapper.text()).not.toContain('pid ')
  session.tasks.one!.started = create(TaskStartedSchema, { taskId: 'one', pid: 1234 })
  await nextTick()
  expect(wrapper.text()).toContain('pid 1234')
  session.tasks.one!.started.pid = 0
  await nextTick()
  expect(wrapper.text()).not.toContain('pid ')
})

it('clears only finished work and resets collapsed rows when sessions share ids', async () => {
  const wrapper = mount(TasksPane, { global, props: { session: tasks('a') } })
  expect(wrapper.get('pre').text()).toBe('one output')
  await wrapper.get('[aria-label="Stop"]').trigger('click')
  expect(store.stopTask).toHaveBeenCalledWith('a', 'one')
  await wrapper.get('[aria-expanded]').trigger('click')
  expect(wrapper.find('pre').exists()).toBe(false)
  await wrapper.get('[aria-label="Clear finished"]').trigger('click')
  expect(wrapper.text()).toContain('one')
  expect(wrapper.text()).not.toContain('Workflow')
  expect(wrapper.text()).not.toContain('two')
  await wrapper.setProps({ session: tasks('b') })
  expect(wrapper.get('pre').text()).toBe('one output')
  expect(wrapper.text()).toContain('Workflow')
  expect(wrapper.text()).toContain('two')
  await wrapper.setProps({ session: createSessionState('c') })
  expect(wrapper.text()).toContain('No background tasks')
})

function agents(id: string, remote: boolean) {
  const session = createSessionState(id, { remote, remoteControllable: false })
  session.subagentOrder = ['first', 'second']
  for (const name of session.subagentOrder) {
    session.subagents[name] = {
      id: name, name, type: '', parentId: '', toolUseId: '', team: '', model: '', state: 'queued',
      currentTool: '', steps: [], toolCalls: 0, inputTokens: 0, outputTokens: 0, tokens: 0, costUsd: 0,
      startedAt: 0, finishedAt: 0, report: '', error: '', worktreePath: '', worktreeBranch: ''
    }
  }
  return session
}

it('opens only one agent, resets selection and respects remote controls', async () => {
  const wrapper = mount(AgentsPane, { global, props: { session: agents('a', false) } })
  const buttons = wrapper.findAll('[aria-label="Transcript"]')
  await buttons[0]!.trigger('click')
  await buttons[1]!.trigger('click')
  expect(wrapper.findAll('section')).toHaveLength(1)
  expect(wrapper.get('section').text()).toBe('second')
  await wrapper.get('[aria-label="Stop agent"]').trigger('click')
  expect(store.stopSubagent).toHaveBeenCalledWith('a', 'first')
  await wrapper.setProps({ session: agents('b', true) })
  expect(wrapper.find('section').exists()).toBe(false)
  expect(wrapper.find('[aria-label="Stop agent"]').exists()).toBe(false)
})

it('keeps the graph visible after clearing the last completed task', async () => {
  const session = reactive(tasks('graph'))
  session.taskOrder = ['two']
  session.taskGraph = [{
    id: 'node', title: 'Graph node', status: 'done', description: '', ownerName: '',
    blockedBy: [], waitingFor: [], team: '', note: ''
  }]
  const wrapper = mount(TasksPane, { global, props: { session } })
  await wrapper.get('[aria-label="Clear finished"]').trigger('click')
  const graph = wrapper.get('[data-task-graph]')
  expect(graph.text()).toContain('Graph node')
  expect(graph.text()).toContain('1 of 1 done')
  session.taskGraph[0]!.status = 'in_progress'
  await nextTick()
  expect(graph.text()).toContain('0 of 1 done')
  expect(wrapper.text()).not.toContain('No background tasks')
})

it('skips missing activity records and shows the first local port in the task summary', () => {
  const session = tasks('work')
  session.taskOrder.unshift('pending')
  session.meta.cwd = '/workspace'
  session.tasks.one!.tail = 'localhost:3000 ready, forwarding to localhost:9000'
  const wrapper = mount(TasksPane, { global, props: { session } })
  expect(wrapper.text()).toContain('· :3000')
  expect(wrapper.text()).toContain('Running 1')
  expect(wrapper.text()).toContain('Finished 1')
})

it('distinguishes active work from queued agents and keeps stopped work muted', () => {
  const work = tasks('work')
  work.tasks.two!.state = 'stopped'
  const pane = mount(TasksPane, { global, props: { session: work } })
  expect(pane.findAll('svg.text-accent .h-spin')).toHaveLength(1)
  expect(pane.find('svg.text-ok').exists()).toBe(true)
  const stopped = pane.findAllComponents(UiIcon).find(icon => icon.props('name') === 'x')
  expect(stopped?.classes()).toContain('text-muted')
  const session = agents('agents', false)
  session.subagents.second!.state = 'stopped'
  const agentPane = mount(AgentsPane, { global, props: { session } })
  expect(agentPane.find('svg.text-accent').exists()).toBe(true)
  expect(agentPane.find('.h-spin').exists()).toBe(false)
  expect(agentPane.find('svg.text-bad').exists()).toBe(true)
})

it('keeps undeclared phases first and regroups agents in declared order as the workflow changes', async () => {
  const session = reactive(tasks('workflow'))
  const workflow = session.workflows.one!
  workflow.phases = ['Prepare', 'Review']
  workflow.agents = ['Review', 'Other', 'Prepare', 'Review'].map((phase, i) => ({
    agentId: String(i), label: 'Agent ' + i, phase, state: 'running' as const, cached: false, error: ''
  }))
  const wrapper = mount(TasksPane, { global, props: { session } })
  expect(wrapper.text()).toMatch(/Agent 1.*Prepare.*Agent 2.*Review.*Agent 0.*Agent 3/)
  workflow.agents[1]!.phase = 'Review'
  workflow.phases.unshift('Plan')
  await nextTick()
  expect(wrapper.text()).toMatch(/Plan.*Prepare.*Agent 2.*Review.*Agent 0.*Agent 1.*Agent 3/)
})
