import { create } from '@bufbuild/protobuf'
import { base64 } from './attachments'
import { ContentBlockSchema, MessageSchema, Role, type ContentBlock, type Message } from '~/gen/harness/llm/v1/content_pb'
import { TranscriptEntrySchema, type TranscriptEntry } from '~/gen/harness/sync/v1/sync_pb'
import { newUuid } from '~~/modules/platform/identity'
import { textOf } from './reducer'

/**
 * @param entry Synced JSONL line from a desktop or browser.
 * @returns Visible conversation text, excluding tool calls, results and reasoning.
 */
export function resolveChatMessage(entry: TranscriptEntry) {
  if (entry.type !== 'user' && entry.type !== 'assistant') return
  let content: unknown
  try {
    content = JSON.parse(entry.entryJson)?.message?.content
  } catch {
    // Older devices may sync incomplete lines. Preserve the rest of the transcript.
    return
  }
  const blocks: ContentBlock[] = []
  for (const item of Array.isArray(content) ? content : [{ type: 'text', text: content }]) {
    if (item?.type === 'text' && typeof item.text === 'string' && item.text) {
      blocks.push(create(ContentBlockSchema, { block: { case: 'text', value: { text: item.text } } }))
      continue
    }
    if (entry.type !== 'user' || item?.source?.type !== 'base64' || typeof item.source.data !== 'string') continue
    const mediaType = item.source.media_type
    if (typeof mediaType !== 'string' || !/^(image\/(png|jpeg|gif|webp)|application\/pdf)$/.test(mediaType)) continue
    try {
      const data = Uint8Array.from(atob(item.source.data), value => value.charCodeAt(0))
      if (item.type === 'image' && mediaType.startsWith('image/')) blocks.push(create(ContentBlockSchema, { block: { case: 'image', value: { data, mediaType } } }))
      if (item.type === 'document' && mediaType === 'application/pdf') blocks.push(create(ContentBlockSchema, { block: { case: 'document', value: { data, mediaType, title: item.title } } }))
    } catch {
      // A damaged attachment must not hide the rest of a synced conversation.
      continue
    }
  }
  if (blocks.length) return create(MessageSchema, { role: entry.type === 'user' ? Role.USER : Role.ASSISTANT, content: blocks })
}

/**
 * @param sessionId Owning chat.
 * @param parentUuid Last synced entry.
 * @param message Completed chat message.
 * @returns A stable entry for retries of the same append.
 */
export function createChatEntry(sessionId: string, parentUuid: string, message: Message) {
  const type = message.role === Role.USER ? 'user' : 'assistant'
  const content = type === 'user' && message.content.some(({ block }) => block.case !== 'text')
    ? message.content.map(({ block }) => {
        if (block.case === 'image' || block.case === 'document') return {
          type: block.case, title: block.case === 'document' ? block.value.title : undefined,
          source: { type: 'base64', media_type: block.value.mediaType, data: base64(block.value.data) }
        }
        if (block.case === 'text') return { type: 'text', text: block.value.text }
      })
    : textOf(message.content)
  const uuid = newUuid()
  const timestamp = new Date().toISOString()
  return create(TranscriptEntrySchema, {
    type, uuid, parentUuid, timestamp,
    entryJson: JSON.stringify({
      uuid, parentUuid: parentUuid || null, sessionId, type, timestamp,
      message: { role: type, content }
    })
  })
}
