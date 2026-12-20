import { onBeforeUnmount, onMounted, watch, type Ref, type SetupContext } from 'vue'
import type { Terminal, ITheme } from '@xterm/xterm'
import { openExternal } from '~~/modules/platform/desktop'
import { pasteTerminal, mountTerminalScreen, type CursorStyle } from '~/lib/terminal/screen'
import type { Theme } from '~/themes'

// ANSI colours from the theme's tokens: the normal set, and brighter ones mixed toward the strong text colour.
function resolveTheme(t: Theme['tokens']): ITheme {
  const bright = (c: string) => `color-mix(in srgb, ${c} 75%, ${t.strong})`
  const css = (v: string) => {
    // xterm needs concrete colours: resolve color-mix() through a probe element.
    const probe = document.createElement('span')
    probe.style.color = v
    document.body.appendChild(probe)
    const out = getComputedStyle(probe).color
    probe.remove()
    return out
  }
  return {
    background: t.surface,
    foreground: t.text,
    cursor: t.strong,
    cursorAccent: t.surface,
    selectionBackground: css(`color-mix(in srgb, ${t.accent} 35%, transparent)`),
    black: t.raised,
    red: t.bad,
    green: t.ok,
    yellow: t.warn,
    blue: t.accent,
    magenta: t.pink,
    cyan: t.cyan,
    white: t.text,
    brightBlack: t.dimmed,
    brightRed: css(bright(t.bad)),
    brightGreen: css(bright(t.ok)),
    brightYellow: css(bright(t.warn)),
    brightBlue: css(bright(t.accent)),
    brightMagenta: css(bright(t.pink)),
    brightCyan: css(bright(t.cyan)),
    brightWhite: t.strong
  }
}

/** Renderer notifications delivered to the terminal view. */
export type TerminalEvents = { data: [data: string], resize: [cols: number, rows: number], title: [title: string] }

/**
 * Bind a lazy xterm renderer to one mounted terminal pane.
 * @param host Element that receives the renderer.
 * @param props Reactive cursor preferences.
 * @param emit Forward input, dimensions and titles to the connection owner.
 * @returns The pane theme and screen commands available before xterm is ready.
 */
export function useTerminalScreen(host: Ref<HTMLElement | null>, props: { cursorStyle: CursorStyle, cursorBlink: boolean }, emit: SetupContext<TerminalEvents>['emit']) {
  const { theme, appearance } = useAppearance()
  let term: Terminal | null = null
  let fit: { fit: () => void } | null = null
  let release: (() => void) | undefined
  const pending: (string | Uint8Array)[] = []

  const fontFamily = () => getComputedStyle(document.documentElement).getPropertyValue('--font-terminal').trim() || 'ui-monospace, monospace'
  // xterm measures its cells once: load the terminal font (and its bold) before opening or switching to it.
  async function loadFont() {
    const family = fontFamily()
    await Promise.all([`${fontSize()}px ${family}`, `bold ${fontSize()}px ${family}`].map(f => document.fonts.load(f).catch(() => [])))
  }
  const fontSize = () => appearance.value.codeSize || 12.5

  onMounted(async () => {
    const [{ Terminal }, { FitAddon }, { WebglAddon }, { WebLinksAddon }] = await Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
      import('@xterm/addon-webgl'),
      import('@xterm/addon-web-links')
    ])
    await loadFont()
    if (!host.value) return
    term = new Terminal({
      allowProposedApi: true,
      cursorStyle: props.cursorStyle,
      cursorBlink: props.cursorBlink,
      fontFamily: fontFamily(),
      fontSize: fontSize(),
      lineHeight: 1.2,
      scrollback: 10_000,
      theme: resolveTheme(theme.value.tokens),
      macOptionIsMeta: true
    })
    const fitAddon = new FitAddon()
    fit = fitAddon
    term.loadAddon(fitAddon)
    term.loadAddon(new WebLinksAddon((_e, uri) => void openExternal(uri)))
    const unmount = mountTerminalScreen(term, host.value)
    try {
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => webgl.dispose())
      term.loadAddon(webgl)
    } catch {
      // No WebGL here: xterm keeps its DOM renderer.
    }
    const subscriptions = [
      term.onData(d => emit('data', d)),
      term.onResize(({ cols, rows }) => emit('resize', cols, rows)),
      term.onTitleChange(t => emit('title', t))
    ]
    for (const chunk of pending.splice(0)) term.write(chunk)
    const observer = new ResizeObserver(() => {
      if (!term) return
      try {
        fitAddon.fit()
      } catch { /* hidden pane: nothing to measure */ }
    })
    // The WebGL canvas may not paint output written before it was sized; draw it once more.
    const paint = requestAnimationFrame(() => term?.refresh(0, term.rows - 1))
    release = () => {
      cancelAnimationFrame(paint)
      observer.disconnect()
      for (const subscription of subscriptions) subscription.dispose()
      unmount()
    }
    observer.observe(host.value)
    fitAddon.fit()
    emit('resize', term.cols, term.rows)
  })

  watch([theme, () => appearance.value.codeSize, () => appearance.value.terminalFont], async () => {
    if (!term) return
    await loadFont()
    if (!term) return
    term.options.theme = resolveTheme(theme.value.tokens)
    term.options.fontSize = fontSize()
    term.options.fontFamily = fontFamily()
    fit?.fit()
  })
  watch(() => [props.cursorStyle, props.cursorBlink] as const, ([style, blink]) => {
    if (!term) return
    term.options.cursorStyle = style
    term.options.cursorBlink = blink
  })

  onBeforeUnmount(() => {
    pending.length = 0
    release?.()
    term = null
  })

  const screen = {
    write(data: string | Uint8Array) {
      if (term) term.write(data)
      else pending.push(data)
    },
    focus: () => term?.focus(),
    clear: () => term?.clear(),
    selection: () => term?.getSelection(),
    paste: (text: string) => !!term && pasteTerminal(term, text),
    reset() {
      // Each attach replays the buffer. A previous replay can still be waiting for the renderer.
      pending.length = 0
      term?.reset()
    },
    size: () => term ? { cols: term.cols, rows: term.rows } : null
  }

  return { theme, screen }
}
