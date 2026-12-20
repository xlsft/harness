package browser

import (
	"context"
	"errors"
	"time"
)

// Chrome creates its own frontend outside the set of automatically attached pages.
func (b *Browser) toggleDevTools(ctx context.Context) error {
	if b.Attached() {
		return errors.New("developer tools require the embedded browser")
	}
	t, c, err := b.activeTab(ctx)
	if err != nil {
		return err
	}
	b.mu.Lock()
	inspected := t.inspected
	var existing string
	for _, other := range b.tabs {
		if other.inspected == t.id {
			existing = other.id
			break
		}
	}
	b.mu.Unlock()
	if inspected != "" {
		if err := b.CloseTab(ctx, t.id); err != nil {
			return err
		}
		return b.SwitchTab(ctx, inspected)
	}
	if existing != "" {
		return b.SwitchTab(ctx, existing)
	}

	var res struct {
		TargetID string `json:"targetId"`
	}
	if err := c.Call(ctx, "", "Target.openDevTools", map[string]any{"targetId": t.target}, &res); err != nil {
		return err
	}
	if err := b.attachTarget(ctx, c, res.TargetID); err != nil {
		return err
	}
	wait, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	var id string
	err = b.waitFor(wait, func() bool {
		if b.conn != c || b.tabs[t.id] != t {
			return true
		}
		if tools := b.byTarget[res.TargetID]; tools != nil && tools.ready {
			tools.inspected = t.id
			id = tools.id
			return true
		}
		return false
	})
	if err != nil || id == "" {
		return errors.New("Chrome DevTools did not open")
	}
	return b.SwitchTab(ctx, id)
}
