import { addContext, type Item } from '~/lib/context'
import type { SessionState, UserItem } from '~/lib/session/types'
import { resolveTurn } from '~/lib/session/turn'
import type { useTranscriptActions } from './useTranscriptActions'

/**
 * @param session Active transcript owner.
 * @param actions Existing message and turn operations.
 * @param readOnly Whether the session can be driven here.
 * @param submit Shared retry lock.
 * @returns Context handlers bound to the clicked user message or answer.
 */
export function useMessageMenu(
  session: () => SessionState, actions: ReturnType<typeof useTranscriptActions>,
  readOnly: () => boolean, submit: (operation: () => Promise<unknown>) => Promise<void>
) {
  const { messages, turns } = actions
  const append = useState<string>('composer-append', () => '')
  const methods = {
    accepts(event: MouseEvent) {
      return event.target instanceof Element && !event.target.closest('a, button, img, pre, code, input, textarea')
    },
    user(event: MouseEvent, message: UserItem) {
      if (!methods.accepts(event)) return
      const items: Item[] = []
      if (message.text) items.push({ label: tt('Copy message'), icon: 'copy', run: () => messages.copy(message.text) })
      if (!readOnly()) {
        if (message.text) items.push({
          label: tt('Edit in composer'), icon: 'edit',
          run() {
            append.value = message.text
          }
        })
        items.push({ label: tt('Send again'), icon: 'retry', run: () => submit(() => messages.resend(message)) })
        if (!session().meta.unsupported.includes('fork')) items.push({
          label: tt('Fork from here'), icon: 'branch', run: () => messages.fork(message.text, message.id)
        })
      }
      addContext(event, items)
    },
    assistant(event: MouseEvent, id: string, text: string) {
      if (!methods.accepts(event)) return
      const { items, meta } = session()
      const index = items.findIndex(item => item.kind === 'assistant' && item.id === id)
      if (index < 0) return
      const end = items.slice(index + 1).find(item => item.kind === 'turn' || item.kind === 'user')
      const plain = event.currentTarget instanceof HTMLElement ? event.currentTarget.innerText : text
      const commands: Item[] = [
        { label: tt('Copy text'), icon: 'copy', run: () => messages.copy(plain) },
        { label: tt('Copy Markdown'), icon: 'md', run: () => messages.copy(text) }
      ]
      if (!readOnly()) commands.push({
        label: tt('Reply'), icon: 'quote',
        run() {
          append.value = text.split('\n').map(line => '> ' + line).join('\n') + '\n\n'
        }
      })
      if (end?.kind === 'turn' && end.result !== 'interrupted') {
        const turn = end.id
        const hint = turns.readHint(turn)
        commands.push({
          label: actions.speaking.value === turn ? tt('Stop reading') : tt('Read aloud'),
          icon: 'speaker', disabled: hint, run: () => turns.read(turn)
        })
        if (!readOnly()) {
          if (!meta.unsupported.includes('fork')) commands.push({ label: tt('Fork from here'), icon: 'branch', run: () => turns.fork(turn) })
          if (meta.status !== 'working' && resolveTurn(items, turn).prompt) commands.push({
            label: tt('Retry'), icon: 'retry', run: () => submit(async () => turns.retry(turn))
          })
        }
      }
      addContext(event, commands)
    }
  }
  return methods
}
