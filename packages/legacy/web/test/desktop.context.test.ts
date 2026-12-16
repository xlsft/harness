// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import '../../../desktop/src-tauri/src/context.js'

it('suppresses the desktop webview menu before a custom menu stops propagation', () => {
  const input = document.body.appendChild(document.createElement('input'))
  const openMenu = vi.fn((event: MouseEvent) => {
    event.stopPropagation()
    return event.defaultPrevented
  })
  input.addEventListener('contextmenu', openMenu)
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  expect(input.dispatchEvent(event)).toBe(false)
  expect(openMenu).toHaveReturnedWith(true)
  input.remove()
})
