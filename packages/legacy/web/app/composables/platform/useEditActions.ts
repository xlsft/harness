import type * as Context from '~/lib/context'
import { openExternal } from '~~/modules/platform/desktop'

/** @returns Native editing commands for the focused field and the current selection. */
export function useEditActions() {
  return {
    search(text: string): Context.Item {
      return {
        label: tt('Search the web'), icon: 'web-search',
        run: () => openExternal('https://www.google.com/search?q=' + encodeURIComponent(text))
      }
    },
    field(input: HTMLInputElement | HTMLTextAreaElement, text?: string): Context.Item[] {
      const { value, selectionStart, selectionEnd } = input
      if (selectionStart === null || selectionEnd === null || input.disabled) return []
      const actions: Context.Item[] = []
      const current = () => input.isConnected && input.value === value && input.selectionStart === selectionStart && input.selectionEnd === selectionEnd
      // Native editing keeps the browser undo stack and emits the same input events as typing.
      function edit(command: string, replacement?: string) {
        if (!current()) return
        input.focus({ preventScroll: true })
        if (!document.execCommand(command, false, replacement)) throw new Error('Edit unavailable')
      }
      if (!input.readOnly) {
        if (text) actions.push({ label: tt('Cut'), icon: 'edit', kbd: 'meta+x', run: () => edit('cut') })
        actions.push({
          label: tt('Paste'), icon: 'clipboard', kbd: 'meta+v',
          async run() {
            const content = await navigator.clipboard.readText()
            if (content && document.activeElement === input) edit('insertText', content)
          }
        })
      }
      if (value) actions.push({ label: tt('Select all'), icon: 'cursor', kbd: 'meta+a', run: () => input.select() })
      if (!input.readOnly && document.queryCommandEnabled) {
        if (document.queryCommandEnabled('undo')) actions.push({ label: tt('Undo'), icon: 'history', kbd: 'meta+z', divider: true, run: () => edit('undo') })
        if (document.queryCommandEnabled('redo')) actions.push({ label: tt('Redo'), icon: 'retry', kbd: 'meta+shift+z', run: () => edit('redo') })
      }
      return actions
    }
  }
}
