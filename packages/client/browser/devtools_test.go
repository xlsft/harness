package browser

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"image/jpeg"
	"testing"
	"time"
)

func TestLiveDevTools(t *testing.T) {
	m, _ := liveManager(t)
	b, err := m.Session("devtools")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	if _, err := b.Navigate(ctx, testServer(t).URL, true); err != nil {
		t.Fatal(err)
	}
	if err := b.SetViewport(ctx, Viewport{Width: 1000, Height: 810, Scale: 2}); err != nil {
		t.Fatal(err)
	}
	page := b.State().ActiveTabId
	v, err := b.addViewer(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer b.removeViewer(v)
	toggle := func() {
		t.Helper()
		if err := b.userCommand(ctx, v, command{Type: "devTools"}); err != nil {
			t.Fatal(err)
		}
	}
	toggle()
	if err := b.waitFor(ctx, func() bool { return b.dockLocked() != nil }); err != nil {
		t.Fatal("inspector layout missing", err)
	}
	b.mu.Lock()
	dock := *b.dockLocked()
	b.mu.Unlock()
	if state := b.State(); state.ActiveTabId != page || len(state.Tabs) != 1 || dock.Width >= dock.OuterWidth && dock.Height >= dock.OuterHeight {
		t.Fatalf("not docked: %+v %v", dock, state)
	}
	for _, stream := range []struct {
		frames        chan []byte
		id            string
		width, height int
	}{{v.tools, dock.ID, dock.OuterWidth, dock.OuterHeight}, {v.frame, page, dock.Width, dock.Height}} {
	frames:
		for {
			select {
			case f := <-stream.frames:
				cfg, _ := jpeg.DecodeConfig(bytes.NewReader(f[4+binary.BigEndian.Uint32(f):]))
				var h frameHeader
				if json.Unmarshal(f[4:4+binary.BigEndian.Uint32(f)], &h) == nil && h.Tab == stream.id && int(h.Width) == stream.width && int(h.Height) == stream.height && cfg.Width == 2*stream.width && cfg.Height == 2*stream.height {
					break frames
				}
			case <-ctx.Done():
				t.Fatalf("no frames for %+v", stream)
			}
		}
	}
	if err := b.userCommand(ctx, v, command{Type: "mouse", Tab: dock.ID, Event: "move", X: float64(dock.Width + 10), Y: 60}); err != nil {
		t.Fatal(err)
	}
	if _, err := b.NewTab(ctx, "about:blank"); err != nil {
		t.Fatal(err)
	}
	b.mu.Lock()
	hidden := b.dockLocked() == nil
	b.mu.Unlock()
	if !hidden {
		t.Fatal("inspector leaked to another tab")
	}
	if err := b.SwitchTab(ctx, page); err != nil {
		t.Fatal(err)
	}
	toggle()
	if err := b.userCommand(ctx, v, command{Type: "paste", Tab: dock.ID, Text: "stale"}); err == nil {
		t.Fatal("closed inspector input reached the page")
	}
	if err := b.waitFor(ctx, func() bool { return b.dockLocked() == nil }); err != nil {
		t.Fatal(err)
	}
	if b.State().ActiveTabId != page {
		t.Fatal("lost inspected page")
	}
	for {
		select {
		case f := <-v.frame:
			var h frameHeader
			if json.Unmarshal(f[4:4+binary.BigEndian.Uint32(f)], &h) == nil && h.Tab == page && int(h.Width) == dock.OuterWidth && int(h.Height) == dock.OuterHeight {
				return
			}
		case <-ctx.Done():
			t.Fatal("page size was not restored")
		}
	}
}
