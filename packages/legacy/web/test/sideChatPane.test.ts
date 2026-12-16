import { effectScope, nextTick, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useSideChat } from '~/composables/sidechat/useSideChat'
import { SideChatController } from '~/lib/sidechat/controller'
import { MockSideChatsApi } from '~~/test/fixtures/work/sidechat'
import type { SessionState } from '~/lib/session/types'

const connection = reactive({ version: 1 })
const closePane = vi.fn()
const quote = ref('')
const api = new MockSideChatsApi()
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~/stores/sideChat.store', () => ({
  useSideChatStore: () => ({ create: (id: string) => new SideChatController(api, api.agent, id, () => ({ model: 'main' })) })
}))
vi.mock('~/composables/panes/usePanes', () => ({ usePanes: () => ({ closePane }) }))
vi.mock('~/composables/composer/useQuoteRequests', async original => ({
  ...await original<typeof import('~/composables/composer/useQuoteRequests')>(),
  useQuoteRequests: () => ({ sideChat: quote })
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup(id: string) {
  vi.stubGlobal('useSessionStore', () => ({ models: [], effort: {} }))
  const scope = effectScope()
  const session = reactive({ meta: { id, remote: false } }) as SessionState
  const pane = scope.run(() => useSideChat(() => session))!
  return { pane, scope, session }
}

it('does not close a replacement pane when an old removal finishes', async () => {
  const { pane, scope } = setup('first')
  const chat = await pane.ctl.value!.newChat()
  const pending = Promise.withResolvers<undefined>()
  vi.spyOn(api, 'remove').mockReturnValueOnce(pending.promise)
  const closing = pane.closeChat(chat!.info.id)
  connection.version++
  pending.resolve(undefined)
  await closing
  expect(closePane).not.toHaveBeenCalled()
  scope.stop()
})

it('scopes the first draft to a local session and retires the controller on disposal', async () => {
  const { pane, scope, session } = setup('second')
  pane.inputText.value = 'private'
  session.meta.id = 'third'
  expect(pane.inputText.value).toBe('')
  session.meta.remote = true
  expect(pane.ctl.value).toBeUndefined()
  session.meta.remote = false
  await nextTick()
  expect(pane.ctl.value?.sessionId).toBe('third')
  scope.stop()
  expect(pane.ctl.value).toBeUndefined()
})
