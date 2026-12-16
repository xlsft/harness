// @vitest-environment happy-dom
import { BrowserSiteDecision } from '~/gen/harness/agent/v1/real_browser_pb'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Question from '~/components/transcript/request/Question.vue'
import Site from '~/components/transcript/request/Site.vue'
import type { BrowserSiteItem, QuestionItem } from '~/lib/session/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiCard from '~~/modules/ui/components/layout/card/Card.vue'

const connection = { version: 0 }
const respondToBrowserSite = vi.fn()
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~/stores/browser.store', () => ({ useBrowserStore: () => ({ respondToBrowserSite }) }))
const global = { components: { UiCard, UiNotice, UiButton }, stubs: { UiIcon: true }, mocks: { tt } }

beforeEach(() => {
  for (const [name, value] of Object.entries({ computed, ref, watch, tt })) vi.stubGlobal(name, value)
})
afterEach(() => vi.unstubAllGlobals())

it('requires a connected site request and locks competing answers until failure', async () => {
  const item: BrowserSiteItem = { kind: 'browserSite', id: 'r', site: 'example.org', url: 'https://example.org', answer: '', state: 'pending' }
  const card = mount(Site, { props: { item, sessionId: 's' }, global })
  const [once, always, deny] = card.findAll('button')
  await once!.trigger('click')
  expect(respondToBrowserSite).not.toHaveBeenCalled()
  connection.version = 1
  respondToBrowserSite.mockRejectedValueOnce(new Error('[unavailable] Retry'))
  once!.element.click()
  always!.element.click()
  await flushPromises()
  expect(respondToBrowserSite).toHaveBeenCalledExactlyOnceWith({ sessionId: 's', requestId: 'r', decision: BrowserSiteDecision.ALLOW_SESSION })
  expect(card.get('[role="alert"]').text()).toBe('Retry')
  await deny!.trigger('click')
  expect(respondToBrowserSite).toHaveBeenLastCalledWith({ sessionId: 's', requestId: 'r', decision: BrowserSiteDecision.DENY })
  expect(card.find('[role="alert"]').exists()).toBe(false)
  card.unmount()
})

it('retains a failed question draft and shares a lock with Skip and queued messages', async () => {
  const item: QuestionItem = {
    kind: 'question', state: 'pending', id: 'q', toolUseId: 't', message: '', resolvedBy: '', answers: [],
    items: [{ type: 'text', header: 'Name', question: 'Name?', options: [], allowOther: false, min: 0, max: 1 }]
  }
  const store = {
    sessions: { s: { queue: [{}] } }, hasChatAnswer: () => true, skipQuestion: vi.fn(), answerWithMessage: vi.fn(),
    answerQuestion: vi.fn().mockRejectedValueOnce(new Error('[unavailable] Retry'))
  }
  vi.stubGlobal('useSessionStore', () => store)
  vi.stubGlobal('useCardDraft', (_key: string, initial: () => unknown) => ({ draft: ref(initial()), clear: vi.fn() }))
  const card = mount(Question, { props: { item, sessionId: 's' }, global })
  await card.get('input').setValue('Name')
  const [answer, skip, queued] = card.findAll('button')
  answer!.element.click()
  skip!.element.click()
  queued!.element.click()
  await flushPromises()
  expect(store.answerQuestion).toHaveBeenCalledExactlyOnceWith('s', 'q', [{ selected: [], text: 'Name', skipped: false }])
  expect(store.skipQuestion).not.toHaveBeenCalled()
  expect(store.answerWithMessage).not.toHaveBeenCalled()
  expect(card.get('input').element.value).toBe('Name')
  expect(card.get('[role="alert"]').text()).toBe('Retry')
  await queued!.trigger('click')
  expect(store.answerWithMessage).toHaveBeenCalledWith('s', 'q')
  card.unmount()
})
