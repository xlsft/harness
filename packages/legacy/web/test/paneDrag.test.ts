// @vitest-environment happy-dom
import { effectScope, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePaneDrag } from '~/composables/panes/usePaneDrag'

function createHost(sessionId = ref('one')) {
  const scope = effectScope()
  const move = vi.fn()
  const host = scope.run(() => usePaneDrag(sessionId, move))!
  return { ...host, move, sessionId, scope }
}

function pointer(type: string, pointerId = 1, clientX = 50) {
  return new PointerEvent(type, { pointerId, clientX, clientY: 50 })
}

function selectionBlocked() {
  return !document.dispatchEvent(new Event('selectstart', { cancelable: true }))
}

let host: ReturnType<typeof createHost>

beforeEach(() => {
  const shared = ref(null)
  vi.stubGlobal('useState', () => shared)
  const target = document.createElement('div')
  target.dataset.pane = 'browser'
  const child = target.appendChild(document.createElement('div'))
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100))
  vi.spyOn(document, 'elementFromPoint').mockReturnValue(child)
  host = createHost()
})

afterEach(() => {
  host.scope.stop()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.removeAttribute('style')
})

it('preserves a click below the drag threshold and releases selection', () => {
  host.startDrag('files', pointer('pointerdown', 1, 0))
  expect(selectionBlocked()).toBe(true)
  window.dispatchEvent(pointer('pointermove', 1, 4))
  expect(host.drag.value).toBeNull()
  document.body.style.cursor = 'pointer'
  window.dispatchEvent(pointer('pointerup', 1, 4))
  expect(host.move).not.toHaveBeenCalled()
  expect(selectionBlocked()).toBe(false)
  expect(document.body.style.cursor).toBe('pointer')
})

it('shares the preview across hosts and accepts only the initiating pointer', () => {
  const other = createHost(host.sessionId)
  host.startDrag('files', pointer('pointerdown', 1, 0))
  other.startDrag('terminal', pointer('pointerdown', 2, 0))
  window.dispatchEvent(pointer('pointermove', 2))
  expect(host.drag.value).toBeNull()
  window.dispatchEvent(pointer('pointermove', 1, 5))
  expect(other.drag.value).toEqual({ src: 'files', target: 'browser', region: 'left' })
  window.dispatchEvent(pointer('pointercancel', 2))
  window.dispatchEvent(pointer('pointerup', 2))
  other.scope.stop()
  expect(host.drag.value?.target).toBe('browser')
  window.dispatchEvent(pointer('pointerup', 1, 5))
  expect(host.move).toHaveBeenCalledExactlyOnceWith('files', 'browser', 'left')
  expect(other.move).not.toHaveBeenCalled()
  expect(host.drag.value).toBeNull()
  expect(selectionBlocked()).toBe(false)
})

it.each(['cancel', 'blur', 'unmount', 'session'])('releases listeners and styles without applying a drop on %s', (reason) => {
  const style = document.body.style
  style.setProperty('cursor', 'help', 'important')
  style.setProperty('user-select', 'text')
  style.setProperty('-webkit-user-select', 'auto')
  const before = style.cssText
  host.startDrag('files', pointer('pointerdown', 1, 0))
  window.dispatchEvent(pointer('pointermove'))
  expect(host.drag.value?.region).toBe('center')
  expect(style.cursor).toBe('grabbing')
  expect(style.userSelect).toBe('none')
  if (reason === 'cancel') window.dispatchEvent(pointer('pointercancel'))
  if (reason === 'blur') window.dispatchEvent(new Event('blur'))
  if (reason === 'unmount') host.scope.stop()
  if (reason === 'session') host.sessionId.value = 'two'
  expect(selectionBlocked()).toBe(false)
  expect(style.cssText).toBe(before)
  expect(host.drag.value).toBeNull()
  window.dispatchEvent(pointer('pointermove'))
  window.dispatchEvent(pointer('pointerup'))
  expect(host.move).not.toHaveBeenCalled()
  expect(host.drag.value).toBeNull()
})

it('clears the highlighted target outside a pane', () => {
  host.startDrag('files', pointer('pointerdown', 1, 0))
  window.dispatchEvent(pointer('pointermove'))
  expect(host.drag.value?.target).toBe('browser')
  vi.mocked(document.elementFromPoint).mockReturnValue(null)
  window.dispatchEvent(pointer('pointermove'))
  expect(host.drag.value?.target).toBeNull()
  window.dispatchEvent(pointer('pointerup'))
  expect(host.move).not.toHaveBeenCalled()
})
