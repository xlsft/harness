package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestHostedSchedule(t *testing.T) {
	for _, test := range []struct{ name, task, want string }{
		{"timezone", `"trigger":{"kind":"cron","timezone":"America/New_York","cron":"0 9 * * 1-5"}`, `"next":"2026-03-09T13:00:00Z"`},
		{"interval", `"trigger":{"kind":"interval","everySeconds":600}`, `"next":"2026-03-06T15:10:00Z"`},
		{"webhook", `"trigger":{"kind":"webhook"}`, "{}"},
		{"file", `"trigger":{"kind":"file","paths":["*.go"]}`, `"problem"`},
		{"session", `"sessionId":"old","trigger":{"kind":"interval","everySeconds":60}`, `"problem"`},
		{"worktree", `"worktree":true,"trigger":{"kind":"webhook"}`, `"problem"`},
	} {
		t.Run(test.name, func(t *testing.T) {
			var out bytes.Buffer
			in := strings.NewReader(`{"base":"2026-03-06T15:00:00Z","task":{"prompt":"summarize",` + test.task + `}}`)
			if err := hostedSchedule(in, &out); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(out.String(), test.want) {
				t.Fatalf("got %s, want %s", out.String(), test.want)
			}
		})
	}
}
