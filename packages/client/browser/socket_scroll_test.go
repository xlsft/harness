package browser

import (
	"context"
	"slices"
	"testing"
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
