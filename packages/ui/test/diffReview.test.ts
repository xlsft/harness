import { ref, shallowRef } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { createSessionState } from '~/lib/session/reducer'
import type { DiffComment } from '~/lib/review'
import { useDiffReview } from '~/composables/review/useDiffReview'

afterEach(() => vi.unstubAllGlobals())

it('routes comments synchronously to their session and never mixes replies on session changes', () => {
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
  session.value = one
  expect(review.comments.value).toHaveLength(1)
  review.onReply(comment, 'next')
  expect(send.mock.calls.map(([id]) => id)).toEqual(['one', 'two', 'one'])
  expect(review.threadOf(review.comments.value[0]!).map(entry => entry.text)).toEqual(['Check this', 'next'])
})
