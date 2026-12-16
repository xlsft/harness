import { expect, it } from 'vitest'
import { threads } from '~/lib/files/threads'
import type { DiffComment } from '~/lib/review'
import type { AssistantItem, UserItem } from '~/lib/session/types'
import { parseReview } from '~/utils/review'

const comment: DiffComment = { id: 'id', path: '/work/src/file', line: 2, side: 'new', hunk: 0, sign: ' ', code: 'context', text: 'why?' }
const message = threads.format([comment], '/work')
const thread = { ...comment, thread: [{ text: comment.text, message }] }
const user: UserItem = { id: 'u', kind: 'user', text: message, attachments: [] }
const assistant: AssistantItem = {
  id: 'a', kind: 'assistant', model: 'm', toolUseIds: [], streaming: false,
  blocks: [{ type: 'thinking', text: 'private' }, { type: 'text', text: 'visible' }]
}

it('keeps the exact line sign and path needed by the review card', () => {
  expect(parseReview(message)).toEqual([{ path: 'src/file', line: 2, sign: ' ', code: 'context', text: 'why?' }])
})

it('distinguishes queued questions from delivered questions awaiting an answer', () => {
  expect(threads.resolve(thread, [])[0]!.reply).toBeNull()
  expect(threads.resolve(thread, [user])[0]!.reply).toEqual({ text: '', streaming: true })
})

it('selects the latest matching turn and stops at the next user message', () => {
  const answer = threads.resolve(thread, [
    user, assistant, user, assistant,
    { ...assistant, streaming: true, blocks: [...assistant.blocks, { type: 'text', text: 'more' }] },
    { ...user, text: 'next question' }, assistant
  ])
  expect(answer).toEqual([{ text: 'why?', reply: { text: 'visible\nmore', streaming: true } }])
})
