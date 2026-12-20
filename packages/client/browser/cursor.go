package browser

import (
	"context"
	"time"
)

// Only return a keyword. A page's custom cursor URLs must never load in the host UI.
const cursorAt = `function(x, y) {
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
			t, c := b.tabs[b.active], b.conn
			b.mu.Unlock()
			if t == nil || c == nil || t.id != cmd.Tab {
				continue
			}
			lookup, cancel := context.WithTimeout(ctx, time.Second)
			var cursor string
			err := b.callIsolated(lookup, c, t, cursorAt, []any{cmd.X, cmd.Y}, &cursor)
			cancel()
			if err == nil && len(v.cursor) == 0 {
				v.send(map[string]string{"type": "cursor", "tab": t.id, "cursor": cursor})
			}
		}
	}
}
