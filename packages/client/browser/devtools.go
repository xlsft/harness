package browser

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

// dock describes the space reserved by Chrome's native splitter for the inspected page.
type dock struct {
	ID          string `json:"id"`
	X           int    `json:"x"`
	Y           int    `json:"y"`
	Width       int    `json:"width"`
	Height      int    `json:"height"`
	OuterWidth  int    `json:"outerWidth"`
	OuterHeight int    `json:"outerHeight"`
}

// Chrome paints the inspected page in a separate surface. Observe its placeholder
// in the isolated DevTools world so moving the native splitter resizes the page.
const watchDock = `async function() {
	const deadline = performance.now() + 5000
	let slot
	while (!(slot = document.querySelector('.root-view > .split-widget > [slot=main]'))) {
		if (performance.now() > deadline) throw Error('No inspected page slot')
		await new Promise(resolve => setTimeout(resolve, 50))
	}
	const update = () => {
		const {x,y,width,height} = slot.getBoundingClientRect()
		harnessDock(JSON.stringify({x:Math.round(x),y:Math.round(y),width:Math.round(width),height:Math.round(height),outerWidth:innerWidth,outerHeight:innerHeight}))
	}
	new ResizeObserver(update).observe(slot)
	window.addEventListener('resize',update)
	update()
}`

func (b *Browser) toggleDevTools(ctx context.Context) error {
	b.toolsMu.Lock()
	defer b.toolsMu.Unlock()
	if b.Attached() {
		return errors.New("developer tools require the embedded browser")
	}
	t, c, err := b.activeTab(ctx)
	if err != nil {
		return err
	}
	b.mu.Lock()
	existing := t.tools
	b.mu.Unlock()
	if existing != nil {
		if err := b.CloseTab(ctx, existing.id); err != nil {
			return err
		}
		wait, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		return b.waitFor(wait, func() bool { return b.tabs[existing.id] != existing })
	}
	b.mu.Lock()
	size := b.viewport
	b.mu.Unlock()
	sizeToolsWindow(ctx, c, t.target, size)
	var res struct {
		TargetID string `json:"targetId"`
	}
	if err := c.Call(ctx, "", "Target.openDevTools", map[string]any{"targetId": t.target}, &res); err != nil {
		return err
	}
	b.mu.Lock()
	b.openingTools, b.toolsOwner = res.TargetID, t.id
	b.mu.Unlock()
	defer func() {
		b.mu.Lock()
		b.openingTools, b.toolsOwner = "", ""
		b.mu.Unlock()
	}()
	if err := b.attachTarget(ctx, c, res.TargetID); err != nil {
		return err
	}
	wait, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	var tools *tab
	err = b.waitFor(wait, func() bool {
		if b.conn != c || b.tabs[t.id] != t {
			return true
		}
		if candidate := b.byTarget[res.TargetID]; candidate != nil && candidate.ready {
			tools = candidate
			return true
		}
		return false
	})
	if err != nil || tools == nil {
		return errors.New("Chrome DevTools did not open")
	}
	if err = c.Call(wait, tools.session, "Runtime.addBinding", map[string]any{"name": "harnessDock", "executionContextName": "harness"}, nil); err == nil {
		err = b.callIsolated(wait, c, tools, watchDock, nil, nil)
	}
	if err != nil {
		_ = b.CloseTab(ctx, tools.id)
		return err
	}
	b.syncScreencast()
	return nil
}

func (b *Browser) dockLocked() *dock {
	if page := b.tabs[b.active]; page != nil && page.tools != nil {
		return page.tools.bounds
	}
	return nil
}

func (b *Browser) updateDockLocked(c *conn, tools *tab, params json.RawMessage) {
	var binding struct{ Name, Payload string }
	var bounds dock
	page := b.tabs[tools.inspected]
	if page == nil || page.tools != tools || json.Unmarshal(params, &binding) != nil || binding.Name != "harnessDock" || json.Unmarshal([]byte(binding.Payload), &bounds) != nil {
		return
	}
	if bounds.OuterWidth != b.viewport.Width || bounds.OuterHeight != b.viewport.Height {
		return
	}
	if bounds.Width <= 0 || bounds.Height <= 0 || bounds.X < 0 || bounds.Y < 0 || bounds.OuterWidth > maxViewport || bounds.OuterHeight > maxViewport || bounds.Width > bounds.OuterWidth-bounds.X || bounds.Height > bounds.OuterHeight-bounds.Y {
		return
	}
	bounds.ID = tools.id
	if tools.bounds != nil && *tools.bounds == bounds {
		return
	}
	tools.bounds = &bounds
	b.notifyLocked(true)
	go b.resizeInspected(c, page, &bounds)
}

func (b *Browser) resizeInspected(c *conn, page *tab, expected *dock) {
	b.dockMu.Lock()
	defer b.dockMu.Unlock()
	b.mu.Lock()
	if b.conn != c || b.tabs[page.id] != page || (expected != nil && (page.tools == nil || page.tools.bounds != expected)) {
		b.mu.Unlock()
		return
	}
	vp := b.viewport
	if page.tools != nil && page.tools.bounds != nil {
		vp.Width, vp.Height = page.tools.bounds.Width, page.tools.bounds.Height
	}
	b.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if applyViewport(ctx, c, page.session, vp, "") != nil {
		return
	}
	b.mu.Lock()
	if b.tabs[b.active] == page && b.dockLocked() == expected {
		b.sc.needsStart = true
	}
	b.mu.Unlock()
	b.syncScreencast()
}

func (b *Browser) inputTab(ctx context.Context, cmd command) (*tab, *conn, error) {
	page, c, err := b.activeTab(ctx)
	if err != nil || cmd.Tab == "" {
		return page, c, err
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if tools := page.tools; tools != nil && tools.id == cmd.Tab && tools.ready {
		return tools, c, nil
	}
	return nil, nil, errors.New("developer tools closed")
}

// Native docking uses the window content area even with device emulation.
// Older Chromium builds without setContentsSize retain their emulated size.
func sizeToolsWindow(ctx context.Context, c *conn, target string, vp Viewport) {
	var window struct{ WindowID int }
	if c.Call(ctx, "", "Browser.getWindowForTarget", map[string]any{"targetId": target}, &window) == nil {
		_ = c.Call(ctx, "", "Browser.setContentsSize", map[string]any{"windowId": window.WindowID, "width": vp.Width, "height": vp.Height}, nil)
	}
}
