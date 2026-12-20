import { ref, shallowRef } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { createSessionState } from '~/lib/session/reducer'
import type { DiffComment } from '~/lib/review'
import { useDiffReview } from '~/composables/review/useDiffReview'

afterEach(() => vi.unstubAllGlobals())

it('routes comments synchronously to their session and never mixes replies on session changes', async () => {
  const send = vi.fn()
  vi.stubGlobal('useSessionStore', () => ({ send }))
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  const one = createSessionState('one')
  const session = shallowRef(one)
  const review = useDiffReview(() => session.value)
  const comment: DiffComment = { id: 'a', path: '/file', side: 'new', line: 1, hunk: 0, sign: '+', code: 'foo', text: 'Check this' }
  review.comments.value = [comment]
  session.value = createSessionState('two')
  expect(review.comments.value).toEqual([])
  review.onReply(comment, 'late reply')
  review.comments.value = [{ ...comment, id: 'b', text: 'Other session' }]
  await Promise.resolve()
  session.value = one
  expect(review.comments.value).toHaveLength(1)
  await review.onReply(comment, 'next')
  expect(send.mock.calls.map(([id]) => id)).toEqual(['one', 'two', 'one'])
  expect(review.threadOf(review.comments.value[0]!).map(entry => entry.text)).toEqual(['Check this', 'next'])
})

it('retains unconfirmed comments and reconciles replies by client id before retry', async () => {
  const send = vi.fn().mockRejectedValueOnce(new Error('offline'))
  vi.stubGlobal('useSessionStore', () => ({ send }))
  vi.stubGlobal('useState', (_key: string, init: () => unknown) => ref(init()))
  const session = createSessionState('one')
  const review = useDiffReview(() => session)
  const comment: DiffComment = { id: 'a', path: '/file', side: 'new', line: 1, hunk: 0, sign: '+', code: 'foo', text: 'Check this' }
  review.comments.value = [comment]
  await Promise.resolve()
  expect(review.comments.value).toEqual([])
  const original = review.pending.value[0]!
  expect(original.sending).toBeUndefined()
  await review.retry(original)
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
  send.mockRejectedValueOnce(new Error('lost acknowledgement'))
  await review.onReply(comment, 'again')
  expect(review.threadOf(review.comments.value[0]!)).toHaveLength(1)
  const draft = review.pending.value[0]!
  session.delivered[draft.uuid] = 'user1'
  await review.retry(draft)
  expect(send).toHaveBeenCalledTimes(3)
  expect(review.threadOf(review.comments.value[0]!)).toHaveLength(2)
  expect(review.pending.value).toEqual([])
})
