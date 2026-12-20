package browser

import (
	"context"
	"time"
)

// A non-passive listener keeps Chromium wheel updates synchronized with the main
// thread during a gesture. Compositor-only scrolling periodically repeats a frame
// in CDP. Never cancel the native event or leave the listener on an idle page.
// Only return a keyword. A page's custom cursor URLs must never load in the host UI.
const updatePointer = `function(x, y, wheel) {
	if (wheel && !globalThis.harnessWheelTimer) {
		const idleMs = 180
		const release = () => {
			window.removeEventListener("wheel", renew, true)
			delete globalThis.harnessWheelTimer
		}
		const renew = () => {
			clearTimeout(globalThis.harnessWheelTimer)
			globalThis.harnessWheelTimer = setTimeout(release, idleMs)
		}
		window.addEventListener("wheel", renew, { capture: true, passive: false })
		renew()
	}
	let root = document, element
	for (;;) {
		const hit = root.elementFromPoint(x, y)
		if (!hit || hit === element) break
		element = hit
		if (!hit.shadowRoot) break
		root = hit.shadowRoot
	}
	if (!element) return 'default'
	const cursor = getComputedStyle(element).cursor.split(',').pop().trim()
	if (cursor !== 'auto') return cursor
	if (element.closest('a[href],area[href]')) return 'pointer'
	if (element.isContentEditable || element.matches('textarea,input:is([type=text],[type=email],[type=search],[type=password],[type=url],[type=tel],:not([type]))')) return 'text'
	return 'default'
}`

func (b *Browser) watchCursor(ctx context.Context, v *viewer) {
	for {
		select {
		case <-ctx.Done():
			return
		case cmd := <-v.cursor:
			b.mu.Lock()
			t, c, attached := b.tabs[b.active], b.conn, b.attached
			if t != nil && t.tools != nil && t.tools.id == cmd.Tab {
				t = t.tools
			}
			b.mu.Unlock()
			if t == nil || c == nil || t.id != cmd.Tab {
				continue
			}
			lookup, cancel := context.WithTimeout(ctx, time.Second)
			var cursor string
			err := b.callIsolated(lookup, c, t, updatePointer, []any{cmd.X, cmd.Y, cmd.Event == "wheel" && !attached && cmd.Modifiers == 0}, &cursor)
			cancel()
			if err == nil && len(v.cursor) == 0 {
				v.send(map[string]string{"type": "cursor", "tab": t.id, "cursor": cursor})
			}
		}
	}
}
