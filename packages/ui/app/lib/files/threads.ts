import type { DiffComment, ThreadEntry } from '~/lib/review'
import type { TranscriptItem } from '~/lib/session/types'
import { formatReview } from '~/utils/review'
import { diff } from './diff'

function resolveReply(items: TranscriptItem[], message: string): ThreadEntry['reply'] {
  const text = message.trim()
  const at = items.findLastIndex(item => item.kind === 'user' && item.text.trim() === text)
  if (at < 0) return null
  let reply: ThreadEntry['reply'] = { text: '', streaming: true }
  for (let index = at + 1; index < items.length; index++) {
    const item = items[index]!
    if (item.kind === 'user') break
    if (item.kind !== 'assistant') continue
    const answer = item.blocks.filter(block => block.type === 'text').map(block => block.text).join('\n').trim()
    if (answer) reply = { text: answer, streaming: item.streaming }
  }
  return reply
}

/** Match a line review to the exact user message carrying it in the transcript. */
export const threads = {
  /**
   * @param comments Line comments being sent in a single message.
   * @param cwd Session working directory.
   * @returns The plain text used by both the agent and the transcript review card.
   */
  format(comments: DiffComment[], cwd: string): string {
    return formatReview(comments.map(comment => ({
      path: diff.relative(comment.path, cwd),
      line: comment.line,
      sign: comment.sign ?? (comment.side === 'old' ? '-' : '+'),
      code: comment.code,
      text: comment.text
    })))
  },

  /**
   * @param comment Review attached to the selected line.
   * @param items Transcript including any streaming responses.
   * @returns Each question and the last visible assistant response before the next user message.
   */
  resolve(comment: DiffComment, items: TranscriptItem[]): ThreadEntry[] {
    return (comment.thread ?? []).map(entry => ({ text: entry.text, reply: resolveReply(items, entry.message) }))
  }
}
