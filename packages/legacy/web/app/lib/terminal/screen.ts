import type { ITerminalOptions, Terminal } from '@xterm/xterm'

/** A cursor shape supported by the installed terminal renderer. */
export type CursorStyle = NonNullable<ITerminalOptions['cursorStyle']>

/**
 * Mount one xterm renderer. Keep its initial viewport alive through the first
 * timer tick, even if a splitter replaces its DOM node during the same render.
 * @returns A teardown function for this screen only.
 */
export function mountTerminalScreen(screen: Pick<Terminal, 'open' | 'dispose'>, host: HTMLElement) {
  screen.open(host)
  let opening = true
  let released = false

  // xterm 5.5 queues an uncancellable syncScrollArea timer in Viewport's constructor.
  // Disposing its renderer before that callback makes it read missing dimensions.
  setTimeout(() => {
    opening = false
    if (released) screen.dispose()
  }, 0)

  return () => {
    if (released) return
    released = true
    if (!opening) screen.dispose()
  }
}

/**
 * Paste printable text without adding an Enter key or allowing escape sequences.
 * @param screen Active xterm renderer.
 * @param text Clipboard or reviewed code.
 * @returns Whether the terminal can receive the complete text without submitting lines.
 */
export function pasteTerminal(screen: Pick<Terminal, 'paste' | 'modes' | 'focus'>, text: string) {
  const content = text.replace(/(?:\r?\n)+$/, '')
  if (!content || /\p{Cc}/u.test(content.replace(/[\r\n\t]/g, ''))) return false
  if (/[\r\n\t]/.test(content) && !screen.modes.bracketedPasteMode) return false
  screen.focus()
  screen.paste(content)
  return true
}
