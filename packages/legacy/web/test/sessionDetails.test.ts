// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import DetailsSection from '~/components/details/Section.vue'
import Pane from '~/components/details/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'
import { basename, formatCount } from '~/utils/format'
import { tt } from '~~/modules/locales/runtime'
import UiToggle from '~~/modules/ui/components/form/toggle/Toggle.vue'

const connection = reactive({ version: 1 })
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~/composables/session/useSessionMenus', () => ({
  useSessionMenus: () => ({ folderMenu: [], branchMenu: [], relayMenu: [] })
}))

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function setup(session = createSessionState('first', { relayAvailable: true })) {
  const show = vi.fn()
  vi.stubGlobal('useShow', () => ({ show }))
  const relay = vi.fn()
  const monitor = vi.fn()
  const add = vi.fn()
  for (const [key, value] of Object.entries({
    ref, computed, tt, basename, formatCount,
    useToast: () => ({ add }), useNow: () => ref(10_000), usePanes: () => ({}),
    useSessionStore: () => ({ setSessionRelay: relay }), useVcsStore: () => ({ setPrMonitor: monitor })
  })) vi.stubGlobal(key, value)
  const wrapper = mount(Pane, {
    props: { session },
    global: {
      mocks: { tt, formatCount },
      components: { UiToggle, DetailsSection },
      stubs: {
        UiIconButton: true, UiIcon: true, PageRowMenu: true, DetailsContext: true, EnvironmentModal: true,
        EnvironmentDirectoryPicker: true, DiffPullRequest: true, AppExternalLink: true, EnvironmentFolderMenu: true,
        UTooltip: { template: '<span><slot /></span>' }
      }
    }
  })
  return { wrapper, show, relay, monitor, add }
}

it('locks each details switch independently and releases it after a failure', async () => {
  const { wrapper, relay, monitor, add } = setup()
  const request = Promise.withResolvers<undefined>()
  relay.mockReturnValueOnce(request.promise)
  const control = wrapper.get('[role=switch][aria-label="Remote control"]')
  await Promise.all([control.trigger('click'), control.trigger('click')])
  await wrapper.get('[role=switch][aria-label="Auto-fix"]').trigger('click')
  expect(relay).toHaveBeenCalledExactlyOnceWith('first', true)
  expect(monitor).toHaveBeenCalledExactlyOnceWith('first', true)
  expect(control.attributes('disabled')).toBeDefined()
  request.reject(new Error('[unavailable] Try again'))
  await flushPromises()
  expect(add).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ description: 'Try again' }))
  expect(control.attributes('disabled')).toBeUndefined()
})

it('retires pending switches and late notices when the connection changes', async () => {
  const { wrapper, relay, add } = setup()
  const request = Promise.withResolvers<undefined>()
  relay.mockReturnValueOnce(request.promise)
  const control = wrapper.get('[role=switch][aria-label="Remote control"]')
  await control.trigger('click')
  connection.version++
  await flushPromises()
  await control.trigger('click')
  expect(relay).toHaveBeenCalledTimes(2)
  request.reject(new Error('old server'))
  await flushPromises()
  expect(add).not.toHaveBeenCalled()
})

it('shows the last three distinct output names from the shared edit tool families', () => {
  const session = createSessionState('first')
  for (const name of ['Write', 'Edit', 'NotebookEdit', 'MultiEdit', 'Read']) {
    const path = '/project/' + name + '.txt'
    session.items.push({
      kind: 'tool', id: name, name, input: name === 'NotebookEdit' ? { notebook_path: path } : { file_path: path },
      summary: '', status: 'ok', output: '', result: null, resultSummary: '', durationMs: 10, startedAt: 0, messageId: 'm', grouped: false
    })
  }
  const { wrapper } = setup(session)
  expect(wrapper.findAll('button[title$=".txt"]').map(link => link.text())).toEqual(['Edit.txt', 'NotebookEdit.txt', 'MultiEdit.txt'])
})

it('opens the successful edit by path even when file names collide', async () => {
  const session = createSessionState('first')
  for (const status of ['ok', 'ok', 'running', 'error', 'interrupted'] as const) {
    const id = String(session.items.length)
    session.items.push({
      kind: 'tool', id, name: 'Write', input: { file_path: '/' + id + '/file.txt' },
      summary: '', status, output: '', result: null, resultSummary: '', durationMs: 10, startedAt: 0, messageId: 'm', grouped: false
    })
  }
  const { wrapper, show } = setup(session)
  const buttons = wrapper.findAll('button[title$=".txt"]')
  expect(buttons.map(button => button.text())).toEqual(['/0/file.txt', '/1/file.txt'])
  await buttons[1]!.trigger('click')
  expect(show).toHaveBeenCalledWith(expect.objectContaining({ kind: 'file', path: '/1/file.txt' }))
})

it('reserves the drag handle for Environment and skips unsupported activity sections', () => {
  const session = createSessionState('first', { unsupported: ['sub_sessions'], remote: true })
  session.taskOrder = ['server', 'missing', 'build']
  for (const id of ['server', 'build']) {
    session.tasks[id] = {
      id, toolUseId: '', command: id, description: '', outputPath: '',
      state: id === 'server' ? 'running' : 'done', exitCode: 0, durationMs: 0, startedAt: 0, tail: 'localhost:4321'
    }
  }
  const { wrapper } = setup(session)
  expect(wrapper.findAll('[data-panel-header]')).toHaveLength(1)
  expect(wrapper.get('section[aria-label="Environment"] [data-panel-header]').exists()).toBe(true)
  expect(wrapper.find('[aria-label="Agents"]').exists()).toBe(false)
  const tasks = wrapper.get('section[aria-label="Background tasks"]').text()
  expect(tasks).toContain('1 running')
  expect(tasks).toContain('1 finished')
  expect(tasks).toContain(':4321')
  expect(wrapper.find('[aria-label="Auto-fix"]').exists()).toBe(false)
  expect(wrapper.get('[aria-label="Remote control"]').attributes('disabled')).toBeDefined()
})
