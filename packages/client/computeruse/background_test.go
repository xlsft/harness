package computeruse

import (
	"context"
	"errors"
	"testing"
)

// backgroundDriver sends input to the app's process until the platform says it cannot, then falls back to the front.
type backgroundDriver struct {
	*fakeDriver
	unavailable bool
	background  []bool
}

func (d *backgroundDriver) Background() bool { return true }

func (d *backgroundDriver) Click(ctx context.Context, c Click) error {
	if c.Background && d.unavailable {
		d.unavailable = false
		return ErrBackgroundUnavailable
	}
	d.mu.Lock()
	d.background = append(d.background, c.Background)
	d.mu.Unlock()
	if c.Background {
		// The user's app stays in front, so the fake's foreground check does not apply.
		d.mu.Lock()
		d.clicks = append(d.clicks, c)
		d.mu.Unlock()
		return nil
	}
	return d.fakeDriver.Click(ctx, c)
}

func TestBackgroundInputKeepsTheUserAppInFront(t *testing.T) {
	d := &backgroundDriver{fakeDriver: newFake()}
	m := &Manager{Driver: d}
	_ = m.SetEnabled(true)
	c := m.Session("s1")
	if _, err := c.RequestAccess(context.Background(), &answerer{approve: approveAll}, "tu", "", []string{notes}); err != nil {
		t.Fatal(err)
	}
	shoot(t, c, notes)

	d.mu.Lock()
	d.front = terminal
	d.mu.Unlock()
	if _, err := c.Click(context.Background(), ClickRequest{App: notes, X: 5, Y: 5}); err != nil {
		t.Fatal(err)
	}
	d.mu.Lock()
	activated := len(d.activate)
	front := d.front
	d.mu.Unlock()
	if activated != 0 || front != terminal {
		t.Fatalf("brought %v to the front, activated %d times", front, activated)
	}
	d.mu.Lock()
	last := d.background[len(d.background)-1]
	d.mu.Unlock()
	if !last {
		t.Fatal("the click was not sent in the background")
	}

	// The app cannot take background input: bring it forward once and send it there.
	d.mu.Lock()
	d.unavailable = true
	d.front = terminal
	d.mu.Unlock()
	if _, err := c.Click(context.Background(), ClickRequest{App: notes, X: 5, Y: 5}); err != nil {
		t.Fatal(err)
	}
	d.mu.Lock()
	activated = len(d.activate)
	front = d.front
	last = d.background[len(d.background)-1]
	d.mu.Unlock()
	if activated != 1 || front != notes {
		t.Fatalf("fallback: front %s, activated %d times", front, activated)
	}
	if last {
		t.Fatal("the fallback click was still sent in the background")
	}
}

// A paused control refuses input before anything reaches the driver.
func TestPausedRefusesBeforetheDriver(t *testing.T) {
	d, m, c := setup(t, notes)
	shoot(t, c, notes)
	m.setPaused(true)
	if _, err := c.Click(context.Background(), ClickRequest{App: notes, X: 5, Y: 5}); err == nil || !errors.Is(err, ErrPaused) {
		t.Fatalf("%v", err)
	}
	if d.inputCount() != 0 {
		t.Fatal("input went through while paused")
	}
}
