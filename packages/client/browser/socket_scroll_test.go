package browser

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestWheelBacklogPreservesInputOrder(t *testing.T) {
	wheel := command{Type: "mouse", Event: "wheel", X: 50, Y: 60, DeltaX: 0.5, DeltaY: 10}
	ctrl := wheel
	ctrl.Modifiers = 2
	moved := ctrl
	moved.Y++
	click := command{Type: "mouse", Event: "down"}
	input := make(chan command, 8)
	input <- wheel
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var got []command
	dispatchCommands(ctx, input, func(cmd command) {
		got = append(got, cmd)
		if len(got) == 1 {
			for _, next := range []command{wheel, wheel, wheel, click, wheel, ctrl, moved} {
				input <- next
			}
		}
		if cmd == moved {
			cancel()
		}
	})
	sum := wheel
	sum.DeltaX, sum.DeltaY = 1.5, 30
	if !slices.Equal(got, []command{wheel, sum, click, wheel, ctrl, moved}) {
		t.Fatalf("dispatched %+v", got)
	}
}

type wheelTransport struct {
	transport
	writes []int
}

func (w *wheelTransport) send(data []byte) error {
	var input struct{ Params struct{ DeltaY int } }
	if err := json.Unmarshal(data, &input); err != nil {
		return err
	}
	w.writes = append(w.writes, input.Params.DeltaY)
	return nil
}

func TestWheelPipeline(t *testing.T) {
	wire := &wheelTransport{}
	c := &conn{t: wire, pending: make(map[int64]chan message)}
	v := newViewer()
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	for i := range cap(v.wheels) {
		if err := v.sendWheel(ctx, c, "page", map[string]any{"deltaY": i}); err != nil {
			t.Fatal(err)
		}
	}
	if !slices.Equal(wire.writes, []int{0, 1, 2}) {
		t.Fatalf("out of order writes %v", wire.writes)
	}
	blocked, stop := context.WithCancel(ctx)
	stop()
	if err := v.sendWheel(blocked, c, "page", nil); err != context.Canceled {
		t.Fatalf("expected cancellation under backpressure, got %v", err)
	}
	c.mu.Lock()
	c.pending[2] <- message{Error: &cdpError{Message: "failed wheel"}}
	delete(c.pending, 2)
	c.mu.Unlock()
	select {
	case msg := <-v.msgs:
		if !strings.Contains(string(msg), "failed wheel") {
			t.Fatalf("unexpected reply %s", msg)
		}
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	cancel()
	v.scroll.Wait()
	if len(v.wheels) != 0 || len(c.pending) != 0 {
		t.Fatal("canceled wheel replies were not released")
	}
}
