// @vitest-environment happy-dom
import { create as createMessage } from '@bufbuild/protobuf'
import { PrepareIssueSessionResponseSchema } from '~/gen/harness/agent/v1/trackers_pb'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, markRaw, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SessionCreate from '~/components/session/Create.vue'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'
import { useSessionDraft } from '~/composables/session/useSessionDraft'
import { useIssuesStore } from '~/stores/issues.store'
import { useSessionStore } from '~/stores/session.store'
import { composerFile } from '~/utils/composer'
import { MockTransport } from '~~/test/fixtures/transport'

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

function setup(query: Record<string, string> = {}) {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport({ tick: 0 }))
  const issues = useIssuesStore()
  const route = reactive({ query })
  const create = vi.spyOn(session, 'createSession').mockResolvedValue('new')
  const send = vi.spyOn(session, 'send').mockResolvedValue(undefined)
  const link = vi.spyOn(issues, 'linkSession')
  vi.stubGlobal('useRoute', () => route)
  vi.stubGlobal('useRouter', () => ({ replace: vi.fn() }))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useState', (_key: string, initial: () => unknown) => ref(initial()))
  vi.stubGlobal('useLinkDraft', () => ref(null))
  let draft!: ReturnType<typeof useSessionDraft>
  function open() {
    mount({
      setup() {
        draft = useSessionDraft(vi.fn())
        return () => null
      }
    })
    return draft
  }
  return { open, create, send, session, route, issues, link }
}

it('keeps the remote session summary inside the folder card above the choices', () => {
  const { session } = setup({ fork: 'remote', cwd: '/repo' })
  session.sessions.remote = createSessionState('remote', { title: 'Open calculator', deviceName: 'Laptop' })
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useSlashMenu', vi.fn())
  vi.stubGlobal('useSshStore', () => ({}))
  const page = mount(SessionCreate, {
    global: {
      mocks: { tt },
      stubs: [
        'PageHeader', 'SessionGreeting', 'AppMascot', 'UiIcon', 'UiOption', 'UiMenu',
        'SessionCreateEnvMenu', 'SessionCreateWorktree', 'SessionCreateProjectImport',
        'ComposerBox', 'ComposerSessionControls', 'EnvironmentFolderMenu', 'SshConnectModal',
        'UiModal', 'SessionCreateRemoteStart', 'EnvironmentDirectoryPicker', 'UiField', 'UiSelect', 'UiToggle', 'UiButton'
      ]
    }
  })
  const choices = page.get('[role="radiogroup"]').element
  const summary = choices.previousElementSibling
  expect(summary?.textContent).toContain('Open calculator')
  expect(summary?.textContent).toContain('from Laptop')
  expect(page.get('session-create-worktree-stub').element.parentElement).toBe(choices.parentElement)
  expect(page.get('session-create-project-import-stub').element.parentElement).toBe(choices.parentElement)
})

it('prepares the issue once, keeps a failed worktree draft and links the in-place retry', async () => {
  const { open, create, send, link, issues } = setup({ issue: 'crd_1' })
  const prepare = vi.spyOn(issues, 'prepareIssueSession').mockResolvedValue(createMessage(PrepareIssueSessionResponseSchema, { folder: '/repo', branch: 'issue/1', prompt: ' Work on issue ' }))
  const draft = open()
  await flushPromises()
  expect(draft.folder.cwd.value).toBe('/repo')
  expect(draft.options.worktree.value).toBe(true)
  expect(create).not.toHaveBeenCalled()
  create.mockRejectedValueOnce(new Error('Branch unavailable'))
  await draft.start()
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/repo', worktree: { baseRef: '', branch: 'issue/1' } }))
  expect(draft.launch.worktreeFailed.value).toBe(true)
  expect(draft.prompt.text.value).toBe(' Work on issue ')
  expect(link).not.toHaveBeenCalled()
  await draft.startInPlace()
  expect(prepare).toHaveBeenCalledOnce()
  expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ cwd: '/repo', worktree: undefined }))
  expect(link).toHaveBeenCalledExactlyOnceWith('crd_1', 'new', '')
  expect(send).toHaveBeenCalledExactlyOnceWith('new', 'Work on issue', [])
  expect(draft.prompt.text.value).toBe('')
})

it('reads attachment-only drafts before creation and gives pull requests precedence over the base ref', async () => {
  const { open, create, send } = setup({ cwd: '/repo' })
  const draft = open()
  await flushPromises()
  draft.options.worktree.value = true
  draft.folder.baseRef.value = 'main'
  draft.folder.fromPr.value = ' 42 '
  draft.prompt.files.value = [composerFile(new File(['test'], 'invalid.zip', { type: 'application/zip' }))]
  await draft.start()
  expect(create).not.toHaveBeenCalled()
  expect(draft.launch.error.value).toContain('invalid.zip')
  expect(draft.launch.worktreeFailed.value).toBe(false)
  expect(draft.prompt.files.value).toHaveLength(1)
  draft.prompt.files.value = [composerFile(new File(['note'], 'readme.txt'))]
  await Promise.all([draft.start(), draft.start()])
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ worktree: { baseRef: '', fromPr: '42' } }))
  expect(send).toHaveBeenCalledExactlyOnceWith('new', '', [expect.objectContaining({ name: 'readme.txt' })])
  expect(draft.prompt.files.value).toEqual([])
})

it('passes the chosen checkout and model to the host without creating a local session', async () => {
  const { open, create, send } = setup({ draft: ' Review changes ' })
  const draft = open()
  await flushPromises()
  const hosted = vi.spyOn(draft.launch, 'startHosted').mockResolvedValue(undefined)
  draft.options.pickModel('chosen', '')
  draft.destination.draft.value.repositoryKey = 'example.org/org/project'
  draft.pickHost('machine')
  await draft.start()
  expect(hosted).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    hostId: 'machine', model: 'chosen', repositoryKey: 'example.org/org/project', prompt: 'Review changes'
  }), [], expect.any(Function))
  expect(create).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it('abandons local creation when the connection changes while reading a file', async () => {
  const { open, session, create, send } = setup()
  const draft = open()
  await flushPromises()
  const read = Promise.withResolvers<ArrayBuffer>()
  const file = new File(['note'], 'note.txt')
  vi.spyOn(file, 'arrayBuffer').mockReturnValueOnce(read.promise)
  draft.prompt.files.value = [composerFile(file)]
  const pending = draft.start()
  session.transport = markRaw(new MockTransport({ tick: 0 }))
  read.resolve(new ArrayBuffer(4))
  await pending
  expect(create).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
  expect(draft.prompt.files.value).toHaveLength(1)
})

it('ignores a superseded issue response even after reopening the same issue', async () => {
  const { open, issues, route } = setup({ issue: 'first' })
  const old = Promise.withResolvers<Awaited<ReturnType<typeof issues.prepareIssueSession>>>()
  const failed = Promise.withResolvers<never>()
  vi.spyOn(issues, 'prepareIssueSession')
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(failed.promise)
    .mockResolvedValueOnce(createMessage(PrepareIssueSessionResponseSchema, { folder: '/current', branch: 'current', prompt: 'Current' }))
  const draft = open()
  route.query.issue = 'second'
  await flushPromises()
  route.query.issue = 'first'
  await flushPromises()
  old.resolve(createMessage(PrepareIssueSessionResponseSchema, { folder: '/old', branch: 'old', prompt: 'Old' }))
  failed.reject(new Error('Previous issue'))
  await flushPromises()
  expect(draft.prompt.text.value).toBe('Current')
  expect(draft.folder.cwd.value).toBe('/current')
  expect(draft.launch.error.value).toBe('')
})

it('drops an old branch and link when the issue leaves the creation route', async () => {
  const { open, issues, route, link, create } = setup({ issue: 'crd_1' })
  vi.spyOn(issues, 'prepareIssueSession').mockResolvedValue(createMessage(PrepareIssueSessionResponseSchema, { folder: '/repo', branch: 'issue/1', prompt: 'Work' }))
  const draft = open()
  await flushPromises()
  delete route.query.issue
  await flushPromises()
  draft.prompt.text.value = 'Unrelated work'
  await draft.start()
  expect(create.mock.calls[0]![0].worktree?.branch).toBeUndefined()
  expect(link).not.toHaveBeenCalled()
})

it('does not attach an accepted issue to a replacement server with the same issue ID', async () => {
  const { open, issues, session, link, create } = setup({ issue: 'crd_1' })
  vi.spyOn(issues, 'prepareIssueSession').mockResolvedValue(createMessage(PrepareIssueSessionResponseSchema, { folder: '/repo', branch: 'issue/1', prompt: 'Work' }))
  const draft = open()
  await flushPromises()
  draft.prompt.text.value = 'Edited draft'
  session.transport = markRaw(new MockTransport({ tick: 0 }))
  await flushPromises()
  expect(draft.prompt.text.value).toBe('Edited draft')
  await draft.start()
  expect(create.mock.calls[0]![0].worktree?.branch).toBeUndefined()
  expect(link).not.toHaveBeenCalled()
})

it('links a hosted draft to the issue it used without claiming a local branch', async () => {
  const { open, issues, link } = setup({ issue: 'crd_1' })
  vi.spyOn(issues, 'prepareIssueSession').mockResolvedValue(createMessage(PrepareIssueSessionResponseSchema, { branch: 'issue/1', prompt: 'Work' }))
  const draft = open()
  await flushPromises()
  draft.destination.host.value = 'machine'
  vi.spyOn(draft.launch, 'startHosted').mockImplementation(async (_, __, accept) => {
    accept?.('hosted')
  })
  await draft.start()
  expect(link).toHaveBeenCalledExactlyOnceWith('crd_1', 'hosted', '')
})

it('links the issue submitted with the session even when creation clears the route', async () => {
  const { open, issues, route, link, create } = setup({ issue: 'crd_1' })
  vi.spyOn(issues, 'prepareIssueSession').mockResolvedValue(createMessage(PrepareIssueSessionResponseSchema, { folder: '/repo', branch: 'issue/1', prompt: 'Work' }))
  const draft = open()
  await flushPromises()
  create.mockImplementationOnce(async () => {
    delete route.query.issue
    return 'created'
  })
  await draft.start()
  expect(link).toHaveBeenCalledExactlyOnceWith('crd_1', 'created', 'issue/1')
})

it('uses one launch snapshot for the request and defaults while attachments load', async () => {
  const { open, create, send } = setup({ cwd: '/original', draft: 'First message' })
  const draft = open()
  await flushPromises()
  draft.options.worktree.value = true
  draft.options.pickModel('before', '')
  draft.folder.baseRef.value = 'main'
  const read = Promise.withResolvers<ArrayBuffer>()
  const file = new File(['notes'], 'notes.txt')
  vi.spyOn(file, 'arrayBuffer').mockReturnValueOnce(read.promise)
  draft.prompt.files.value = [composerFile(file)]
  const pending = draft.start()
  draft.choose('/later')
  draft.options.pickModel('after', '')
  draft.options.worktree.value = false
  draft.prompt.text.value = 'Later edit'
  const later = composerFile(new File(['next'], 'next.txt'))
  draft.prompt.files.value.push(later)
  read.resolve(new ArrayBuffer(5))
  await pending
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    cwd: '/original', model: 'before', worktree: { baseRef: 'main' }
  }))
  expect(send).toHaveBeenCalledExactlyOnceWith('new', 'First message', [expect.objectContaining({ name: 'notes.txt' })])
  expect(JSON.parse(localStorage.getItem('harness-new-session')!)).toMatchObject({ model: 'before', worktree: true })
  expect(JSON.parse(localStorage.getItem('harness-recent-cwds')!)).toEqual(['/original'])
  expect(draft.prompt.text.value).toBe('Later edit')
  expect(draft.prompt.files.value).toEqual([later])
})

it('does not send to another connection when creation resolves after reconnect', async () => {
  const { open, session, create, send } = setup({ draft: 'First message' })
  const notify = vi.fn()
  vi.stubGlobal('useToast', () => ({ add: notify }))
  const draft = open()
  await flushPromises()
  const started = Promise.withResolvers<string>()
  create.mockReturnValueOnce(started.promise)
  const pending = draft.start()
  await flushPromises()
  expect(create).toHaveBeenCalledOnce()
  session.transport = markRaw(new MockTransport({ tick: 0 }))
  started.resolve('new')
  await pending
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ color: 'warning' }))
  expect(send).not.toHaveBeenCalled()
  expect(draft.prompt.text.value).toBe('First message')
})

it('switches from a hosted project draft to a local folderless chat', async () => {
  const { open, route, create } = setup({ new: '1', cwd: '/repo' })
  const draft = open()
  draft.destination.host.value = 'remote'
  draft.prompt.text.value = 'Hello'
  route.query.cwd = ''
  await flushPromises()
  expect(draft.folder.cwd.value).toBe('')
  expect(draft.destination.host.value).toBe('')
  await draft.start()
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ cwd: '', worktree: undefined }))
})
