import { effectScope, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePullRequest } from '~/composables/review/usePullRequest'
import type { PullRequestDraft } from '~~/modules/rpc/runtime/types'

const drafts = new Map()
const connectionVersion = ref(1)
vi.mock('~/stores/session.store', () => ({
  useSessionStore: () => ({ sessions: {}, get connectionVersion() { return connectionVersion.value } })
}))
const store = { getPullRequestDraft: (key: string) => drafts.get(key), setPullRequestDraft: (key: string, value: unknown) => drafts.set(key, value), draftPullRequest: vi.fn(), createPullRequest: vi.fn() }
const openExternal = vi.hoisted(() => vi.fn())
const notify = vi.fn()
vi.mock('~/stores/vcs.store', () => ({ useVcsStore: () => store }))
vi.mock('~~/modules/platform/desktop', () => ({ openExternal }))

const branch: PullRequestDraft = {
  title: 'Change', body: 'Details', baseBranch: 'main', headBranch: 'feature', repositoryKey: 'demo/repo',
  commits: 2, diffStat: '', dirty: false, needsPush: true, drafted: true, note: '', provider: 'gh'
}
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  drafts.clear()
  scope = effectScope()
  vi.stubGlobal('useToast', () => ({ add: notify }))
  vi.stubGlobal('tt', (text: string) => text)
  store.draftPullRequest.mockResolvedValue(branch)
})

afterEach(() => {
  scope.stop()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function setup() {
  const open = ref(false)
  const session = ref('first')
  const editor = scope.run(() => usePullRequest(() => session.value, open))!
  open.value = true
  return { ...editor, open, session }
}

it('submits an independent snapshot once and opens the result only on demand', async () => {
  const { form, create, open } = setup()
  await flushPromises()
  form.value.title = 'Edited'
  form.value.monitor = true
  expect(branch.title).toBe('Change')
  store.createPullRequest.mockResolvedValue({ url: 'https://example.test/1', number: 1, title: 'Edited' })
  const pending = create()
  form.value.body = 'Later edit'
  await create()
  await pending
  expect(store.createPullRequest).toHaveBeenCalledExactlyOnceWith('first', {
    title: 'Edited', body: branch.body, baseBranch: 'main', draft: false, monitor: true
  })
  expect(open.value).toBe(false)
  expect(openExternal).not.toHaveBeenCalled()
  notify.mock.calls[0]![0].actions[0].onClick()
  expect(openExternal).toHaveBeenCalledWith('https://example.test/1')
})

it('blocks empty titles and leaves edits available after a rejected request', async () => {
  const { form, create, open, state, canCreate } = setup()
  await flushPromises()
  form.value.title = ' '
  await create()
  expect(store.createPullRequest).not.toHaveBeenCalled()
  form.value.title = 'Try this'
  store.createPullRequest.mockRejectedValue(new Error('[failed_precondition] push failed'))
  await create()
  expect(open.value).toBe(true)
  expect(state.value.error).toBe('push failed')
  expect(form.value.title).toBe('Try this')
  expect(canCreate.value).toBe(true)
})

it('keeps the draft read-only for submission without a provider', async () => {
  store.draftPullRequest.mockResolvedValue({ ...branch, provider: '' })
  const { create } = setup()
  await flushPromises()
  await create()
  expect(store.createPullRequest).not.toHaveBeenCalled()
})

it('does not replace an edited title with a slow draft from an earlier opening', async () => {
  const old = Promise.withResolvers<PullRequestDraft>()
  store.draftPullRequest.mockReturnValueOnce(old.promise)
  const { open, form } = setup()
  await flushPromises()
  open.value = false
  await flushPromises()
  open.value = true
  await flushPromises()
  form.value.title = 'Keep me'
  old.resolve({ ...branch, title: 'Too late' })
  await flushPromises()
  expect(form.value.title).toBe('Keep me')
})

it('cannot close a reopened dialog when an earlier creation succeeds', async () => {
  const { create, open } = setup()
  await flushPromises()
  const pending = Promise.withResolvers<{ number: number, title: string, url: string }>()
  store.createPullRequest.mockReturnValueOnce(pending.promise)
  const first = create()
  open.value = false
  await flushPromises()
  open.value = true
  await flushPromises()
  await create()
  expect(store.createPullRequest).toHaveBeenCalledTimes(1)
  pending.resolve({ number: 7, title: 'Previous creation', url: 'https://example.test/7' })
  await first
  expect(open.value).toBe(true)
  expect(notify).toHaveBeenCalledTimes(1)
})

it('closes on navigation and restores edits only for the original session and branch', async () => {
  const { session, open, form, create } = setup()
  await flushPromises()
  form.value.body = 'Private edits'
  form.value.monitor = true
  session.value = 'other'
  expect(open.value).toBe(false)
  await create()
  expect(store.createPullRequest).not.toHaveBeenCalled()
  open.value = true
  await flushPromises()
  expect(form.value.body).toBe(branch.body)
  expect(form.value.monitor).toBe(false)
  session.value = 'first'
  store.draftPullRequest.mockResolvedValueOnce({ ...branch, headBranch: 'other' })
  open.value = true
  await flushPromises()
  expect(form.value.body).toBe(branch.body)
  open.value = false
  open.value = true
  await flushPromises()
  expect(form.value.body).toBe('Private edits')
  expect(form.value.monitor).toBe(true)
  connectionVersion.value++
  expect(open.value).toBe(false)
  expect(form.value.body).toBe('')
})
