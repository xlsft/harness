import type { Item } from '~/lib/context'
import type { SessionMeta } from '~/lib/session/types'
import { useTerminalDraft } from '~/composables/terminal/useTerminalDraft'
import { saveFile } from '~/lib/download'

/** @returns Commands for a code block in the current session. */
export function useCodeActions() {
  const toast = useToast()
  const draft = useTerminalDraft()
  const append = useState<string>('composer-append', () => '')
  const { openPane } = usePanes()
  return (session: SessionMeta, text: string, language?: string, filename?: string) => {
    const extension = language?.match(/^[a-z0-9]{1,12}$/i)?.[0] || 'txt'
    const name = filename?.split(/[\\/]/).pop()?.replace(/[^\p{L}\p{N}_. -]/gu, '').replace(/^\.+/, '') || 'snippet.' + extension
    const actions: Item[] = [{
      label: tt('Save code as file'), icon: 'download',
      run: () => saveFile(name, async () => new TextEncoder().encode(text), toast)
    }]
    if (!session.remote) {
      actions.push({
        label: tt('Paste into terminal'), icon: 'term',
        run() {
          draft.value = { session: session.id, text }
          openPane('terminal')
        }
      })
    }
    actions.push({
      label: tt('Add to prompt'), icon: 'plus',
      run() {
        append.value = ['```' + (language ?? ''), text.trimEnd(), '```'].join('\n')
      }
    })
    return actions
  }
}
