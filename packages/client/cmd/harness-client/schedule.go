package main

import (
	"encoding/json"
	"io"
	"time"
	_ "time/tzdata"

	"github.com/xlsft/harness/packages/client/schedule"
	"github.com/xlsft/harness/packages/client/server"
)

// hostedSchedule uses the same clock rules as the desktop editor. It never opens a workspace.
func hostedSchedule(input io.Reader, output io.Writer) error {
	var req struct {
		Task schedule.Task
		Base time.Time
	}
	if err := json.NewDecoder(io.LimitReader(input, 2<<20)).Decode(&req); err != nil {
		return err
	}
	t := req.Task
	var result struct {
		Problem string `json:"problem,omitempty"`
		Next    string `json:"next,omitempty"`
	}
	switch {
	case server.ScheduleProblem(t) != "":
		result.Problem = server.ScheduleProblem(t)
	case t.Trigger.Kind == schedule.KindInterval && t.Trigger.EverySeconds > int64((1<<63-1)/time.Second):
		result.Problem = "The interval is too long."
	default:
		if err := t.Validate(); err != nil {
			result.Problem = err.Error()
		} else if next, ok := t.Next(req.Base); ok {
			result.Next = next.UTC().Format(time.RFC3339Nano)
		} else if t.Trigger.Kind != schedule.KindWebhook {
			result.Problem = "No next occurrence."
		}
	}
	return json.NewEncoder(output).Encode(result)
}
