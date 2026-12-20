import { expect, it, vi } from 'vitest'
import { pasteTerminal } from '~/lib/terminal/screen'

it('never submits a trailing newline or allows a bracketed paste escape', () => {
  const screen = { paste: vi.fn(), focus: vi.fn(), modes: { bracketedPasteMode: false } } as unknown as Parameters<typeof pasteTerminal>[0]
  expect(pasteTerminal(screen, 'echo test\r\n')).toBe(true)
  expect(screen.paste).toHaveBeenCalledExactlyOnceWith('echo test')
  expect(pasteTerminal(screen, 'one\ntwo')).toBe(false)
  const bracketed = { ...screen, modes: { ...screen.modes, bracketedPasteMode: true } }
  expect(pasteTerminal(bracketed, 'one\ntwo')).toBe(true)
  expect(pasteTerminal(bracketed, 'a\x1b[201~\nb')).toBe(false)
  expect(screen.paste).toHaveBeenCalledTimes(2)
})
