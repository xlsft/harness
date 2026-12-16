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
