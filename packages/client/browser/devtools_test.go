package browser

import (
	"bytes"
	"context"
	"strings"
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
	id := b.State().ActiveTabId
	if id == page || !strings.HasPrefix(b.TabURL(id), "devtools://") {
		t.Fatalf("unexpected tools tab %s", b.TabURL(id))
	}
frames:
	for {
		select {
		case frame := <-v.frame:
			if bytes.Contains(frame, []byte(`"tab":"`+id+`"`)) {
				break frames
			}
		case <-ctx.Done():
			t.Fatal("no DevTools frame")
		}
	}
	if err := b.SwitchTab(ctx, page); err != nil {
		t.Fatal(err)
	}
	toggle()
	if b.State().ActiveTabId != id || len(b.State().Tabs) != 2 {
		t.Fatal("did not reuse DevTools")
	}
	toggle()
	if b.State().ActiveTabId != page {
		t.Fatal("did not return to inspected page")
	}
}
