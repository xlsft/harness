# Scheduled tasks, goal mode and teams

How xlsft`s harness runs work without someone asking each time. Contracts: `proto/harness/agent/v1/schedules.proto`, `teamwork.proto`, the `DOCUMENT_KIND_SCHEDULE*` kinds of `sync.proto`. Prompt texts: `packages/server/prompts/README.md`.

## Schedules

The desktop Scheduled page edits user-scoped sync documents. Core checks the server clock every ten seconds and uses the bundled `harness-client hosted-schedule` command to validate tasks and calculate the next occurrence with the Go cron parser and timezone database. A desktop connection is only needed to sync changes.

| Responsibility | Implementation |
|---|---|
| Clock, trigger queue, run claims and history | `packages/server/src/services/schedules.ts` |
| Cron and interval calculation | `packages/client/schedule` |
| Desktop editor RPCs and sync | `packages/client/server/schedules.go` |
| Webhook route | `packages/server/src/services/schedule-webhook.ts` |
| Editor | `packages/legacy/web/app/components/scheduled` |

Core migrates compatible synced tasks to the server on inspection. The updated desktop client disables local dispatch even when offline. Update all clients before relying on exclusive execution. Local-only records stay on their original device, paused. Tasks that need local files, worktrees, device engines or attached sessions (including wake-ups and `/loop`) cannot run. The editor keeps the old task until the user saves a compatible configuration.

Once, interval and cron triggers use the user's automatic run preference. After two minutes of lateness, a task runs once if catch-up is enabled. Otherwise the occurrence is marked missed. Manual requests and webhook posts arrive as `DOCUMENT_KIND_SCHEDULE_TRIGGER` documents. A manual request can run a paused compatible task.

Webhooks use `<server>/api/schedules/webhook/<document id>.<secret>`. The server stores the hash. The originating client retains the secret. The runner labels webhook data as untrusted.

Before invoking a model, the server claims an occurrence with a versioned write to the owner's history. A stale running entry becomes interrupted. The restricted hosted client uses the owner's models and read-only tools. Core writes the result to a folderless session and adds its ID to the history.

## Goal mode

`/goal [--max N] <condition>` sets a goal; `stop` and `resume` control it. After each turn a request to the small model reads the conversation and answers `{"met", "reason"}`, so the working model doesn't grade itself. Not met and under the cap: `goal_continue` starts the next turn. An interruption, a failed turn or a check that can't be read three times pauses it; the cap (default 20, setting `goalMaxTurns`) ends it. `GoalUpdated` carries the state to the banner above the composer. A session that closes and resumes comes back paused.

## Teams and the task graph

The graph (`tools/taskgraph.go`) is per session, next to the transcript, shared by the main agent and all its subagents: tasks with dependencies, an atomic claim, cycles refused. What an agent holds goes free when its run ends.

A team is agents started with the same `team` name in the `Agent` tool: ordinary subagents with three additions (`subagent/team.go`). Each is told who it works with. `SendMessage` already reaches any agent of the session, and now the main agent as `lead`. A member that ends a turn with free tasks is told about them instead of settling, and a settled member is woken when one comes free, until it stops taking any. Members are peers of one session on one machine; a team across sessions or machines is not a thing.
