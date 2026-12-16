# Prompt files

The server builds the prompt bundle (`harness.prompts.v1.PromptService/GetBundle`) from this directory
(`HARNESS_PROMPTS_DIR`, default `./prompts`). Files are re-read on every request, so edits apply without a restart.
The bundle `version` is a content hash: it changes exactly when the resolved texts change.

| Path | Bundle field |
|---|---|
| `system/static/NN-<id>.md` | static system sections, ordered by file name; `NN-` is an optional sort prefix and is stripped from the id |
| `system/dynamic/NN-<id>.md` | dynamic sections, placed after the dynamic boundary marker; may contain `{{placeholders}}` |
| `tools/<Name>/description.md` + `tools/<Name>/schema.json` | `tools[<Name>]` (schema is JSON Schema draft-07) |
| `reminders/<id>.md` | `reminders[<id>]` |
| `compaction/instruction.md` | `compaction_instruction` |
| `title/instruction.md` | `title_instruction` |
| `output-styles/<id>.md` | `output_styles[<id>]` (see below) |

Trailing whitespace of each file is trimmed. This README is not part of the bundle.

The behavior every file must implement is specified in `docs/design/prompt-requirements.md`; change the spec
first, then the prompt.

Server-side prompts live next to the bundle files but are never sent to clients:

| Path | Used by |
|---|---|
| `decision/system.md` | system prompt of the `llm` decision provider (`harness.decision.v1.DecisionService`, the client's `auto` mode) |
| `decision/classify/description.md` + `decision/classify/schema.json` | the `classify` tool the classifier must call (`{decision: allow\|deny\|ask, reason, categories[], confidence}`) |
| `decision/typed/question.json` | the question the `decision_model` provider (typed decision models such as TypeSafe's Jev) sends as `questions.decision`: `{type: "choice", instructions, criteria: {allow, ask, deny}}`; the labels must be exactly allow, ask and deny |

They follow the same per-model override rules as everything else (e.g. `overrides/qwen-*/decision/system.md`).
The typed question is matched against the configured decision model id, which may contain a slash, so use a
wildcard such as `overrides/*jev-1.13*/decision/typed/question.json`.

All texts are written from scratch (clean-room); never copy Claude Code's prompts.

## Output styles

`output-styles/<id>.md` defines a built-in style. The file starts with frontmatter, followed by the style text:

```markdown
---
name: Explanatory
description: Does the task and explains the implementation choices along the way
keep-coding-instructions: true
---
Style instructions in Markdown...
```

`name` defaults to the capitalized id, `description` to empty, `keep-coding-instructions` to `true` (when `false`,
the client drops the `doing_tasks` and `tool_policy` sections while the style is active). Built-ins: `default`
(no text, adds nothing), `proactive`, `concise`, `explanatory`, `learning`. The client sends the active style's
text through the `output_style` reminder, so switching styles keeps the prompt cache. User and project styles
(sync, `.harness/output-styles/*.md`) use the same frontmatter but are resolved by the client, not here. Styles
follow the per-model override rules (an empty override file removes the style for that model).

## Placeholders

Clients fill `{{name}}` placeholders; an unknown placeholder becomes empty (and the client logs a warning).

**Dynamic system sections** (`system/dynamic/*`): `cwd`, `platform`, `shell`, `os_version`, `date`, `is_git`,
`git_status`, `model_id`, `model_display_name`, `additional_directories`, `scratchpad_dir`.

**Reminders** (`reminders/<id>.md`, ids and placeholders as listed in `proto/harness/prompts/v1/prompts.proto`):

| id | Placeholders | When the client sends it |
|---|---|---|
| `project_instructions` | `content` | AGENTS.md / user memory, in the first user message |
| `file_changed` | `path`, `diff` | a file the model read changed on disk |
| `empty_file` | `path` | Read of an empty file |
| `interrupted` | — | user message after an interruption |
| `interrupted_tool_use` | — | tool_result of a call cancelled by an interruption |
| `interrupt_reply` | — | not stored: appended to the last user message of one extra request (session model, no thinking, `tool_choice: none`, `auxiliary`, ~150 tokens) right after an interruption; the reply becomes the assistant message that answers the stop |
| `todo_nudge` | — | several turns without TodoWrite on a multi-step task |
| `plan_mode` | `plan_file_path` | plan mode is active |
| `auto_mode` | — | auto mode is active: once per stretch of auto mode and again after a compaction; allows shell reading, searching and mechanical edits, with Read/Edit/Write as the fallback |
| `plan_approved` | `plan_file_path` | the user approved the plan (ExitPlanMode) |
| `plan_rejected` | `feedback` | the user asked to keep planning |
| `mode_changed` | `from`, `to`, `note` | the user switched the session's permission mode (the mode picker or `/plan`): the switch applies from the next tool call, mid-turn; `note` says plan mode's restrictions are off when the switch left plan mode, empty otherwise. The client has a fallback text |
| `agent_report` | `agent_id`, `name`, `agent_type`, `status`, `report`, `details` | a subagent ended: its final message, marked as model output. Rides on the next model request and starts a turn when idle, unless the agent was stopped on request |
| `workflow_report` | `run_id`, `name`, `status`, `result`, `details` | a run of the Workflow tool ended: what its script returned, marked as model output, and how its agents ended. Rides on the next model request and starts a turn when idle, unless the run was stopped on request. |
| `agent_message` | `from`, `message` | the wrapper of what one agent tells another (the task of a new agent, SendMessage); not wrapped in `<system-reminder>` |
| `agent_context` | `agent_id`, `agent_type`, `instructions` | starts the first message of a subagent: what it is, who speaks to it, how to report |
| `agent_fork` | — | starts the first message of a subagent started with `fork`, after `agent_context`: the conversation above is a copy of its parent's, and only the task below is its own. The client has a fallback text |
| `agent_output_invalid` | `error`, `schema` | sends an agent back once when its final message does not validate against the output schema its caller asked for |
| `agent_type_general`, `agent_type_explore`, `agent_type_plan` | none | the `instructions` of the built-in agent types |
| `background_task_done` | `task_id`, `command`, `status`, `tail`, `output_path` | a background Bash command finished: `status` is "exited with code N" or how it was killed, `tail` its last lines ("(no output)" when empty). Rides on the next model request of a running turn, or starts a turn when the session is idle; skipped when a TaskOutput or Wait result already reported the finish |
| `monitor_match` | `task_id`, `description`, `pattern`, `count`, `lines`, `status` | a Monitor found matching lines: a burst is one notice, at most 20 lines. `status` says whether the monitor goes on. Starts a turn when the session is idle |
| `monitor_stopped` | `task_id`, `description`, `pattern`, `reason` | a Monitor ended by itself: its timeout, the background time limit of the session, or too many matches. Starts a turn when the session is idle |
| `demo_recorded` | `recording_id`, `steps`, `apps`, `notes` | the user stopped a demo recording that was kept (computeruse/recording.go): the model reads it with `DemoRecording` and proposes a skill with `DemoSkillSave`. `notes` names the apps whose tier in the active security profile would not let computer use repeat some steps. Starts a turn when the session is idle |
| `terminal_command_done` | `tab_id`, `title`, `command`, `status`, `tail` | after a command the agent started with TerminalRun, the shell got its prompt back (or exited) and the tool result did not report it: `status` says which and that this is no verdict on the command (the exit code is not known; a builtin such as `read` looks the same), `tail` is the end of the screen in an `<untrusted-terminal-output>` block. Rides on the next model request; starts a turn when the session is idle |
| `lsp_diagnostics` | `diagnostics` | errors (no warnings or hints) a language server published after the agent's Edit, Write or NotebookEdit: one `path:line:character: message` a line, at most 20 and 4000 bytes, each told once while it lasts, marked as data. The edit waits for them at most 800 ms; later ones ride on a later request. It never starts a turn. The client has a fallback text |
| `worktree_setup` | `path`, `summary` | what the setup of a new worktree did (`.harness/worktree.json`, docs/design/worktree-setup.md): every step with how it ended and the end of a failed one's output, or that nothing ran and the user was offered a setup. Before the first turn in the worktree (or in the EnterWorktree result instead); later when the user accepts a suggestion. Never starts a turn. The client has a fallback text |
| `hook_context` | `event`, `content` | what a hook of the session's settings reports: context it added, or why it refused something or sent the agent back to work. Rides on the next request; never starts a turn. The client has a fallback text |
| `scheduled_wakeup` | `id`, `repeat`, `note` | a wake-up the model asked for with ScheduleWakeup came due: its own note, marked as such. Starts a turn when the session is idle (`Driver.Wake`); the session reopens if it has to. The client has a fallback text |
| `schedule_trigger` | `source`, `detail` | a scheduled run started by a webhook or by changed files: what happened, escaped so it cannot close `<schedule-trigger-data>`, cut at 64 KB and marked as data with no authority. Goes with the run's first request, beside the user's prompt; it is never the prompt, so the auto mode decider doesn't read it as the user's words. The client has a fallback text |
| `loop_self_paced` | `prompt` | `/loop` without an interval: repeat at a pace the model picks, with ScheduleWakeup. The client has a fallback text |
| `goal_started` | `condition`, `max_turns` | `/goal <condition>` started working; goes with the message that says the goal. The client has a fallback text |
| `goal_continue` | `condition`, `reason`, `turn`, `max_turns` | the check said the goal doesn't hold yet: starts the next turn (`Driver.Wake`). Also after `/goal resume`. The client has a fallback text |
| `goal_check` | `condition`, `conversation` | not a reminder: the check after each turn of a goal, the only user message of an `auxiliary` request to the small-slot model. The reply is a JSON object, `{"met": bool, "reason": string}`; one that can't be read, three times, pauses the goal. Not wrapped in `<system-reminder>` |
| `team_context` | `team` | starts the first message of a subagent started with a `team`: who it works with and how. The client has a fallback text |
| `team_next_task` | `team`, `tasks` | a team member ended its turn with free tasks of its team in the graph, or settled and tasks came free: sent back to take one, until it stops taking any. The client has a fallback text |
| `team_message` | `from`, `message` | a subagent sent the main agent a message (`SendMessage` to `lead`). Wakes it when idle; not the user's words. The client has a fallback text |
| `project_coordinator` | `run_id`, `limits`, `targets` | the brief of a project run's coordinator session, before the goal (the user's first message): split it into graph tasks, start workers with ProjectWorkerStart, finish with ProjectFinish (docs/design/coordinator.md). The client has a fallback text |
| `delegate_started` | `note`, `limits` | `/delegate` in a session: write a brief that stands alone from what was agreed and start a lead session with it (SessionStart with `lead`); `note` is what the user added (may be empty), `limits` the max_helpers / budget_usd the user gave. The client has a fallback text |
| `project_run_resumed` | `status` | the user resumed a paused project run; `status` is the ProjectStatus text. Wakes the coordinator. The client has a fallback text |
| `compacted` | — | first message after a compaction summary |
| `attribution` | `commit`, `pr` | commit / PR attribution lines |
| `output_style` | `name`, `content` | the active output style, at session start and when it changes |
| `skills_listing` | `listing` | the skills the model may start: names and descriptions within a budget (1% of the context window), at session start, when the list changes, after a compaction |
| `skill_invoked` | `name`, `directory`, `arguments`, `content` | the full text of a skill, custom command or prompt built-in that started, by `/name` or the Skill tool; the latest ones come back after a compaction |
| `command_init` | `cwd`, `target`, `existing`, `arguments` | the `/init` built-in: write the repository's instructions file |
| `command_code_review` | `cwd`, `status`, `diff_stat`, `arguments` | the `/code-review` built-in: review the diff, report through ReportFindings |
| `command_deep_research` | `cwd`, `arguments` | the `/deep-research` built-in: split a question, research the pieces in agents, cross-check, answer with sources |
| `command_orchestrate` | `cwd`, `arguments` | the `/orchestrate` built-in: split a large task, run the independent pieces in agents or a workflow, integrate and verify |
| `command_interview` | `cwd`, `arguments` | the `/interview` built-in: ask with AskUserQuestion what the code can't answer, then write down what was settled |
| `command_recap` | `arguments` | the `/recap` built-in: where the session stands, from what it holds; no tools needed |
| `command_artifact` | `type`, `arguments` | the `/artifact` built-in: build a self-contained page of the given type and publish it with ArtifactPublish |
| `command_workflow` | `name`, `arguments` | a saved workflow typed as a command: run it with the Workflow tool |
| `deferred_tools` | `tools` | tools are deferred behind ToolSearch (rarely used built-in tools, see `docs/design/tool-deferral.md`, and MCP tools): one `name: summary` line each, with the first message of every agent that can call ToolSearch and again after a compaction (only what is still unloaded) |
| `mcp_instructions` | `servers` | what MCP servers offer the model (their `instructions`), one `<mcp-server name="...">` block each, cut to a size budget per server and in total and escaped so it cannot close its block. Sent as its own block with the first message and after a compaction, and as a reminder when a server starts later in the session. Marked as coming from the servers, with no user authority. The client has a fallback text |
| `mcp_tools_changed` | `server`, `added`, `removed`, `deferred` | a server's tool list changed while the session runs (`list_changed`, or the catalog moved): names joined with commas, `(none)` when empty; `deferred` are the added tools that must be loaded with ToolSearch. Rides on the next model request |
| `environment_changed` | `directories`, `variables` | the user edited the session's environment while it runs (AgentService UpdateEnvironment / AddSessionDirectory): the working directories now, one per line, and the names of the variables set (never values; "(none)" when empty). Rides on the next model request |
| `session_moved` | `cwd`, `previous`, `branch`, `directories`, `details` | the session moved itself (EnterWorktree, ExitWorktree, ChangeDirectory, RequestDirectory with `move`): where it works now and where it was, its branch ("(none)" when detached or outside git), the working directories one per line, and `details`, which is empty or starts with a newline and carries the project instructions of the new folder when they differ. Rides on the next model request |
| `user_shell_command` | `cwd`, `command`, `exit_code`, `output`, `status` | the user ran a command in the composer's shell mode (AgentService RunShellCommand) and it ended: the directory and command line, the exit code (-1 when it did not exit by itself), stdout then stderr (head and tail kept past 10000 characters; "(no output)" when empty, wrapped in newlines) and `status`, one sentence on how it ended. Command, directory and output are escaped so they cannot close the `<user-shell-...>` tags or open a `<system-reminder>`. Rides on the next model request (the next request of a running turn, or the next turn; it never starts a turn). Not wholly wrapped in `<system-reminder>`: the command and output come first, as the user's |
| `usage_limit_wrap_up` | `provider`, `detail`, `resets` | the provider behind the session is nearly out of usage (a rate-limit window ≥ 97% used, almost no balance left, or ≥ 97% of the monthly budget spent; `harness.agent.v1.UsageLimit` WRAP_UP): finish the piece in hand, start nothing large, leave things consistent, then call WrapUp once with the recap and write the closing message. This is the only reminder that licenses WrapUp: an ordinary turn ends with its answer alone. `provider` is the provider's name, `detail` what ran out (e.g. "5h: 98% used, resets Tue 11:00 PM CET" or "$0.20 left"), `resets` "the limit resets at …" (or "the limit resets"). Sent once per turn, after a model response that has tool calls (the turn goes on); the client has a fallback text |
| `question_reply` | `id`, `response` | User response to a queued question. Continue the original task. |
| `session_message` | `from_id`, `from_name`, `from_title`, `message` | another session sent this one a message (`SessionSend`). Never a user message: no user authority, never the answer to a question or a prompt, not read by the auto mode decider. Wakes an idle session. The client has a fallback text |
| `session_report` | `session_id`, `name`, `title`, `status`, `report` | a session started from this one ended a turn; `report` is the first 400 characters of its latest answer. Wakes this session only when it is idle and none of its children is working; after several wakes in a row with no user message, notes wait for the next user turn. The client has a fallback text |
| `usage_limit_returned` | `provider` | the session has "continue when limits return" on (`SetAutoContinue`), the limit that cut the last turn off has reset, and the client starts the turn itself: pick up the interrupted work where it stopped, without repeating what is done. Messages the limit held are the input of that turn and this rides along; with none it is the turn's only input (`Driver.Wake`). `provider` is the provider's name. The client has a fallback text |
| `pr_activity` | `number`, `url`, `events`, `external`, `marker` | the session's monitored PR had a CI failure, a conflict or new comments (starts a turn when idle, `Driver.Wake`), or was merged or closed (rides on the next request). `events` is the client's own text, one line each; `external` is code-host text (comments, check names, CI log tails), escaped so it cannot close `<pr-external-data>` or open a `<system-reminder>`, and marked as data with no user authority. Not wholly wrapped in `<system-reminder>`. `marker` is the client-built line for the model to end its comments with, `<!-- harness v=1 session=<opaque> kind=<reply|review|status> ts=<UTC RFC3339> -->` (the session reference is a salted hash; nothing else about the owner goes in it). A well-formed marker of any session or version keeps quiet a comment from the logged-in account; a comment without one wakes the session, and so does a marked comment from another account. Waking notes are capped per hour (`prMonitorWakesPerHour`, default 30, 1 to 240, read on each poll), which also stops a loop when the model forgets the marker; the client has a fallback text |
| `pr_detected` | `number`, `url`, `marker` | a shell command opened a PR for the session's branch and none is bound: the model may offer to follow it. `marker` as in `pr_activity`. Rides on the next request. The client has a fallback text |
| `webfetch_summary` | `url`, `prompt`, `content` | not a reminder: the WebFetch summarization prompt. The client fills it with the fetched page (as Markdown) and the tool's `prompt`, sends it as the only user message of an `auxiliary` request to the small-slot model and returns the reply as the tool result. Not wrapped in `<system-reminder>` |
| `bash_background_user` | `task_id`, `output_path` | not a reminder: the Bash tool_result when the user moved the running command to the background (AgentService BackgroundToolCall, reason USER). Not wrapped in `<system-reminder>` |
| `bash_background_queued_message` | `task_id`, `output_path` | not a reminder: the Bash tool_result when the running command was moved to the background so a message the user sent meanwhile is delivered now (SendUserMessage DELIVERY_NOW, or BackgroundToolCall with reason QUEUED_MESSAGE) |
| `bash_background_agent` | `task_id`, `output_path` | not a reminder: the Bash tool_result of a `run_in_background` call |
| `bash_background_timeout` | `timeout`, `task_id`, `output_path` | not a reminder: the Bash tool_result when a foreground command hit its timeout (e.g. "2m0s", "300ms") and was moved to the background |
| `notifications_pending` | — | notifications wait for ReadNotifications (`tools.Notify`). Rides on the next model request of a running turn; starts a turn when the session is idle (Driver.Wake), or when the session opens with some already queued |
| `advisor` | — | not a reminder: the system prompt of the model behind the Advisor tool. The client sends it as the first system block of a tool-less `auxiliary` request to the user's advisor model, followed by a block with a read-only rendering of the session inside `<main_session>`, then the question as the only message. Not wrapped in `<system-reminder>`. The client has a fallback text |
| `pr_draft` | `head`, `base`, `log`, `stat`, `diff` | not a reminder: the prompt of the Create PR button (AgentService DraftPullRequest). The client sends it as the only user message of a tool-less `auxiliary` request to the small-slot model and reads `{"title", "body"}` from the answer. `log`, `stat` and `diff` are escaped like external data. Not wrapped in `<system-reminder>`. The client has a fallback text |
| `ci_review` | `number`, `repo`, `guidance`, `title`, `description`, `truncated`, `diff` | not a reminder: the first message of `harness-client ci review`. The author's title, description and diff are escaped and sit in a `<pr-external-data>` block; `guidance` is empty or the repository owners' `--prompt`; `truncated` is empty or a note that the diff was cut. The final message must match the findings schema the client adds (`--json-schema`). The client has a fallback text |
| `ci_mention` | `repo`, `kind`, `number`, `capabilities`, `author`, `where`, `request`, `title`, `description` | not a reminder: the first message of `harness-client ci mention`, sent only for a comment by someone with write access. `request` is that comment, escaped, in its own block with the author's authority for this task; the title and description are data in a `<pr-external-data>` block. `capabilities` says what the agent can do there. The final message is posted as the reply. The client has a fallback text |
| `side_chat` | — | not a reminder: the system prompt of side chats (AgentService AskSideChat). The client sends it as the first system block of a tool-less `auxiliary` request, followed by a block with a read-only rendering of the main session inside `<main_session>`, then the side chat's history and the question (with its quoted excerpt). Not wrapped in `<system-reminder>` |

Each placeholder appears once per reminder (the tests compare the list of placeholders). `interrupted` must stay
exactly `[Request interrupted by user]`, and `interrupted_tool_use` must start with
`[Request interrupted by user for tool use]`.

## Tools

| Tool | Input | Notes |
|---|---|---|
| `Read`, `Write`, `Edit`, `Glob`, `Grep` | see `schema.json` | M0 file tools |
| `Bash` | `command`, `timeout`, `description`, `run_in_background`, `stdin` | background: returns a task id + output file path at once; a foreground command that hits its timeout is moved to the background; completion arrives as `background_task_done` |
| `MultiRead` | `file_paths` (1–10), shared `offset?`, `limit?`, `pages?` | several known files through Read, in order, each with its own result and error; every path passes its Read permission check before anything is read |
| `MultiEdit` | `file_path`, `edits[]` (`old_string`, `new_string`, `replace_all`) | several replacements in one file, all or none; each sees the result of the ones before it; the rules of Edit apply |
| `LS` | `path`, `ignore` | one directory, folders first, sizes in bytes, version control folders left out; at most 1000 entries; read-only, checked as a read of `path` |
| `TaskStop` | `task_id` | stops a background task, or an agent by its id |
| `Agent` | `description`, `prompt`, `subagent_type`, `model`, `isolation`, `team`, `fork` | starts a subagent in the background and returns its id; its final message arrives as `agent_report` and wakes an idle session. `fork` starts it with a copy of the conversation, on the caller's model, up to the last complete exchange |
| `Advisor` | `question` | asks the user's advisor model (settings key `advisorModel`) about the session, once, with no tools. Offered only when a model is chosen and available. Read-only |
| `SendMessage` | `to`, `message`, `description` | gives a running agent a message after its current tool calls, or continues an ended one with its context |
| `Workflow` | `script`, `script_path`, `name`, `args`, `resume_from` | runs a script that drives many agents, in the background, once the user approved it (name, description and phases in the prompt; not in bypass mode; plan mode refuses). Returns a run id; the result arrives as `workflow_report` and wakes an idle session. TaskStop stops a run. |
| `ListAgents` | `description` | the session's agents and the types that can be started |
| `TaskOutput` | `task_id`, `offset`, `block`, `pattern`, `timeout` | new output since the last TaskOutput read of that task (or from `offset`), with the status; `block` waits for the finish, `pattern` for a new matching line; timeout default 30 s, max 10 min; over 30000 characters keeps the end with a note |
| `Wait` | `task_id` \| `port` (+`host`) \| `path` (+`changed`), `pattern`, `timeout` (required, max 10 min) | waits for a task to finish or print a matching line, a TCP port to accept connections, or a file to exist / change / match; a timeout is a normal result. Read-only, except a port on a host other than this machine (normal permission check); a path outside the working directories is checked like Read |
| `TaskInput` | `task_id`, `input`, `close` | writes to the standard input of a background command started with `stdin: true` on Bash, and can close it. Not read-only: what reads the input runs it |
| `BrowserRecord` | `action: start\|stop` | records the browser's active tab as a GIF in the session's scratch folder; stopping returns its path. Read-only |
| `Monitor` | `task_id` \| `command`, `pattern`, `persistent`, `timeout` (default 1 h, max 24 h) | returns at once; matching lines arrive as `monitor_match`. A `command` is one task with its monitor and stops when the monitor ends; on a `task_id` the monitor gets a task entry of its own (TaskStop ends it, TaskOutput reads its matches). Read-only on a task; with a `command` it is permission-checked as that command in Bash |
| `NotebookEdit` | `notebook_path`, `cell_id` \| `cell_index`, `new_source`, `cell_type`, `edit_mode: replace\|insert\|delete` | rewrites one cell, the rest of the file stays byte for byte; read-before-edit and path rules as Edit; a replaced code cell loses outputs and execution count |
| `DocumentRead` | `file_path`, `operation: structure\|read\|search\|fields\|check\|render\|ocr`, `range`, `pages`, `query`, `offset`, `limit`, `use_engine`, `text_only`, `languages`, `run_outside_sandbox` | reads docx, xlsx, pptx and pdf with addresses and fingerprints; output is marked as untrusted data; see `docs/design/documents.md` |
| `DocumentEdit` | `file_path`, `operation: edit\|create\|merge\|split`, `edits[]`, `spec`, `template`, `sources[]`, `source`, `pages` | rewrites only what changes, verifies a temporary copy first, refuses without a rewind snapshot; read-before-edit and path rules as for Edit |
| `ImageGeneration` | `prompt`, `file_path`, `size`, `count` (1 to 4), `input_images[]`, `quality`, `overwrite` | generates images with the user's image model (`docs/design/images.md`) and writes them atomically, only inside the session's folders; offered only when an image model is set up; permission-checked as a write of `file_path`; the images come back as image blocks |
| `LSP` | `operation: definition\|references\|hover\|document_symbols\|workspace_symbols`, `file_path`, `line`, `character` (from 1), `query` | asks the language server of the file's language, started on first use from what is on PATH (gopls, typescript-language-server or vtsls, pyright-langserver, rust-analyzer, or the `lspServers` setting), and only for a file in a trusted working directory. Read-only; checked as a read of `file_path`. Bounded to 30 s; a server still indexing is reported as such. Turned off by the `lspEnabled` setting |
| `ScheduleWakeup` | `delay_seconds` \| `at` \| `every_seconds` \| `cron`, `note`, `max_runs?` | asks for a turn of this session later (`scheduled_wakeup`); read-only for permissions, device-local (`HARNESS_HOME/schedules`). At least 60 s ahead, at most 10 per session, repeating ones at most 200 runs and a week. Main agent only |
| `ScheduleList` | `{}` | the session's wake-ups and loops; read-only |
| `ScheduleCancel` | `id` | ends one of them; never a schedule the user made on the Scheduled screen |
| `TaskGraphAdd` | `tasks: [{key?, title, description?, blocked_by?, team?}]` | adds to the session's task graph, all or nothing; a dependency cycle is refused. Kept next to the transcript, shared with the session's subagents (`TaskGraphUpdated`) |
| `TaskGraphClaim` | `id?` | takes a task for the calling agent, atomically; default the first free one its team may take. What an agent holds goes free when its run ends |
| `TaskGraphUpdate` | `id`, `status?` (`pending` \| `done` \| `failed` \| `cancelled`), `note?`, `title?`, `description?`, `add_blocked_by?` | only the holder or the main agent changes a held task |
| `TaskGraphList` | `{}` | the graph; read-only |
| `ProjectStatus` | `{}` | a project run's coordinator only: the run, workers, budget and targets; read-only |
| `ProjectWorkerStart` | `task_id`, `prompt`, `target?`, `cwd?`, `model?` | coordinator only: starts a worker session for a ready graph task (worktree, here or a host), in the coordinator's mode, never more; limits enforced by the client |
| `ProjectWorkerMerge` | `worker` | coordinator only: a no-fast-forward merge of a finished local worktree worker's branch; a conflict is aborted. Goes through the permission check |
| `ProjectFinish` | `outcome` (`done` \| `failed`), `summary` | coordinator only: ends the run |
| `TodoWrite` | `todos: [{content, activeForm, status}]` | full replacement; exactly one `in_progress` |
| `AskUserQuestion` | `waitForAnswer?: boolean` (default false), `questions: [{question, header (≤12), type: single\|multi\|text\|yes_no, options: [{label, description?, recommended?}] (2–6, single/multi only), min?, max? (multi), allowOther? (default true)}] (1–4)` | |
| `SessionStart` | `title`, `prompt`, `initiation` (offer\|user_asked\|own_initiative), `context` (fresh\|fork), `worktree`, `model?`, `cwd?` | starts a linked session; `offer` waits for a card's answer, `own_initiative` leaves a proposal (expires after a week) and returns its id |
| `SessionHandoff` | `title`, `remaining_plan` | moves the task in progress to a fork |
| `SessionDismiss` | `task_id` | withdraws an unstarted proposal |
| `SessionList` | `linked?` | the user's sessions: id, title, state, short name |
| `SessionContext` | `scope` (`project` \| `folder` \| `all`), `limit`, `include_current`, `budget_chars` | digests of other local chats in the same git repository including worktrees (default; the folder outside a repo), only the current folder, or everywhere: id, title, folder, branch, state, first prompt, last user message and last answer. Read-only; other-session text is data |
| `SessionSearch` | `query`, `scope`, `session_id`, `limit`, `max_matches`, `context_chars`, `include_tool_results`, `budget_chars` | finds words in other local chats, newest first; returns role, time and excerpt per match. Read-only |
| `SessionRead` | `session_id` (id, unique prefix or `latest`), `offset`, `limit`, `query`, `include_tool_calls`, `include_tool_results`, `budget_chars` | reads one local chat's active-branch transcript, recent end by default, a window from `offset`, or around `query`; escaped as data and paged with `next_offset` |
| `SessionSend` | `to`, `message` | delivers a `session_message`; for a session on another machine it waits in the relay or the user's `SESSION_NOTES` document |
| `SessionArchive` | `id` | only sessions started from this one; every call asks the user |
| `MarkChapter` | `title`, `summary?` | transcript divider and table of contents entry, read from the call |
| `WrapUp` | `recap`, `ask`, `actions` (1–2) | closes a turn only because the provider is nearly out of usage (`usage_limit_wrap_up`): the box under the last message, a button sends its label as the user's reply. Not for ordinary turn ends |
| `EnterWorktree` | `name?`, `base_ref?` | creates a worktree on a new branch and moves the running session into it; refused outside a repository or inside a worktree |
| `ExitWorktree` | `action: keep\|remove`, `discard_changes?` | moves back to the folder entered from; remove refuses uncommitted work, running background tasks and other sessions there; `discard_changes` always asks the user; a branch with commits stays |
| `ChangeDirectory` | `path` | moves the session to a folder inside its working directories; the old ones stay allowed. Read-only for permissions: it cannot widen access |
| `RequestDirectory` | `path`, `reason`, `move?` | a question card with Allow and Deny; only Allow adds the working directory (for this session, kept in its transcript) and, with `move`, moves there |
| `ProposeBranch` | `name`, `reason?` | a question card to accept, type another name or decline; then `git switch` (`-c` for a new branch) |
| `SyncWithBase` | `base_ref?` | worktree only: fetches the base's remote and merges; conflicts come back as a file list with the merge left in progress; never forces |
| `PushNotification` | `title` (≤80), `body` (≤300) | system notification through the frontends (UserNotification event); the client holds it back while a frontend reports the session focused and limits it to one a minute, ten an hour, per session. The result says whether it went out |
| `ReadNotifications` | `{}` | returns and clears what `tools.Notify` queued, oldest first, about 32 KB per call; bodies are escaped, in `<notification source trust="external-data">` blocks |
| `SendUserFile` | `files` (1–10), `caption?`, `status: normal\|proactive`, `display?: auto\|inline\|attachment` | cards in the transcript; files must be regular, inside the working directories or scratchpad, ≤50 MB and not denied by a Read rule, or the whole call is refused. Up to 512 KB per call travels in the result, so other devices see it; the rest is viewable on the session's machine (AgentService ReadSentFile). A proactive file also notifies |
| `ReportFindings` | `findings: [{file, line, summary, failure_scenario, category?, verdict?, outcome?, short_summary?}]`, `level?` | merged into the session's list by file and summary, ordered by the severity the client derives from category and verdict; the frontends draw the latest result as one list linked to the Files pane |
| `Skill` | `skill`, `args?` | starts a skill or custom command (packages/client/skills): its text reaches the model in the next message, wrapped by `skill_invoked`. Read-only when the skill only adds text; a skill with `allowed-tools` or `context: fork` goes through the usual check. Rules: `Skill(name)`, `Skill(name *)`, `Skill`; a skill a deny rule names is also left out of the listing. The folder becomes readable. |
| `PrStatus` | `pr?` (number or URL) | a PR/MR through gh or glab: state, checks, mergeable, review decision, unresolved threads; defaults to the bound PR, then the branch's. Read-only |
| `PrBind`, `PrUnbind` | `pr`; `{}` | attach or detach the PR this session follows (device-local, `HARNESS_HOME/pr-watch`; SessionInfo.pull_request). No prompt: they change no code-host state |
| `PrMonitor` | `enabled` | the client polls the bound PR and wakes the session (`pr_activity`) on a CI failure, a conflict or a new comment; stops at merge, close or session close, resumes after a client restart. Normal permission check; the UI's auto-fix switch is `SetPrMonitor` |
| `PrAutoMerge` | `enabled`, `method?` (merge, squash, rebase) | sets auto-merge; always asks the user (AlwaysAsk: no rule, mode or auto-mode decision can approve it) |
| `SettingsGet` | `key?` | the fixed list of preferences the agent can see, with their values |
| `SettingsSet` | `key`, `value` | one preference of that list; every change asks the user, showing old and new; security settings are refused in the client |
| `OpenInEditor` | `path`, `line?` | the user's editor on the session's machine; argv without a shell; outside the session's folders asks the user; refused when the user is on another machine |
| `RevealPath` | `path` | the platform's file manager; same rules as OpenInEditor |
| `KeepAwake` | `enabled` | the session's "Keep computer awake" switch, the Tools menu's; held while the session works, released when it closes |
| `SessionSetModel` | `model` | from the next model request; within the providers, the policy's list and the usage limits |
| `SessionSetEffort` | `effort` | from the next model request; a level the model offers |
| `SessionSetMode` | `mode` | a stricter mode at once, a more permissive one asks the user, bypass is refused; leaves plan mode only when the user asked, else ExitPlanMode |
| `SessionSetTitle` | `title` | a rename: the automatic title never replaces it |
| `EnterPlanMode` | `{}` | |
| `ExitPlanMode` | `plan` (Markdown) | the client writes it to the plan file and asks the user to approve |
| `ToolSearch` | `query`, `max_results` | offered only while MCP tools are deferred; `select:a,b` or keywords; returns full definitions and makes those tools callable |
| `WebSearch` | `query`, `allowed_domains`, `blocked_domains` | runs on the server (`harness.search.v1.SearchService`); the client formats title, URL, snippet and date and adds a reminder to cite sources; the domain lists cannot be combined |
| `WebFetch` | `url`, `prompt` | fetched locally (http upgraded to https except for private hosts, same-host redirects followed, a cross-host redirect returned as a notice, 10 MB / 60 s limits, HTML converted to Markdown, binary refused, 15-minute cache per URL); the answer comes from the small-slot model with `reminders/webfetch_summary.md` |
| `Show` | `target` (`file` \| `diff` \| `url`), `path`, `line`, `end_line`, `url` | opens the target in the UI's Files, Diff or Browser pane (`ShowRequested` event); read-only, no permission; without a UI that can open panes it reports that nothing was shown |
| `Visual` | `id`, `title`, `html` | renders a self-contained HTML document in the transcript (sandboxed frame, app colours as CSS variables, `harness.send()` posts a `[from visual <id>]` user message); the same `id` adds a version; read-only, no permission; without a UI that renders it reports that nothing was shown |
| `PreviewStart` | `name` \| `url` | `name`: a server of `.harness/launch.json` (`{"servers": [{name, command, args?, port, url?}]}`; the error for a missing or wrong file shows the format), started by the client in its own process group, or reused if it runs; waits until the port answers (90 s; on failure the output tail; a slow server keeps running), refuses a port taken by anything else without touching it, then opens the page in the session's browser and the Browser pane. Checked as a Bash call of the command line (rules, classifier, prompt), or as `BrowserNavigate` for `url` and for a running server; a rule naming `PreviewStart` does not allow it. Kept across close and resume; stopped on session delete and client exit; device-local, never synced |
| `PreviewStop` | `server_id` | ends the server's process group (SIGTERM, then SIGKILL); only this session's servers; classified like TaskStop |
| `PreviewList` | `{}` | the session's servers with status, port, URL and command; read-only |
| `PreviewLogs` | `server_id`, `lines` (≤2000), `level` (`all` \| `error`), `search` | the ring buffer (last 5000 lines, 2 MiB), stdout and stderr in order, escape sequences removed, wrapped in `<untrusted-server-output>`; read-only |
| `TerminalList` | — | the session's tabs of the Terminal pane: id, title, current directory, what holds it (the shell, a program by name and command line, or how the shell exited), how long without output, who opened it; read-only |
| `TerminalRead` | `tab_id`, `lines` (default 200, ≤1000), `wait_for_output_ms` (≤60000) | the tab's text as a person sees it (output replayed on a screen model, escape sequences gone), also of a running program and its alternate screen, wrapped in `<untrusted-terminal-output>`; names the foreground program and how long without output; without `tab_id` the tab the user typed in last; a wait without output is a normal result; read-only |
| `TerminalRun` | `command`, `title` | opens a new tab and types the command (control characters refused); permission as a Bash call with that command in the tab's directory, the prompt says "run in terminal"; brings the tab up (`ShowRequested` KIND_TERMINAL); the prompt coming back within 2 s is reported in the result, later as `terminal_command_done` |
| `TerminalOpen` | `cwd`, `title` | a new tab, inside the working directories; brings it up; no permission |
| `TerminalStop` | `tab_id` | interrupt, then termination, then kill of the foreground command; the shell stays. No permission for a tab the agent opened and the user has not typed in; otherwise the user's approval in every mode |
| `BrowserNavigate` | `url` \| `action` (`back` \| `forward` \| `reload`) | the session's headless Chromium (packages/client/browser), shared with the Browser pane; waits for the load (30 s); returns tab, URL and title. Action: per-site permission (localhost and files allowed; a new site asks; `Browser(domain:<host>)` rules) |
| `BrowserSnapshot` | `ref`, `selector`, `max_chars` | outline of the visible page with stable `[ref_N]` element refs, sensitive fields marked, cut at 24000 characters by default, wrapped in `<untrusted-page-content>`; read-only |
| `BrowserClick` | `ref` \| `x`+`y`, `button`, `double`, `modifiers` | real mouse events at the element's center; reports a covering element, the navigation or new tab it caused; action |
| `BrowserType` | `ref`, `text`, `clear` (default true), `submit` | inserts text (chooses an option on a select); password, one-time-code, payment and identity fields are refused unless the user approves that call (user-only prompt, whatever the mode); action |
| `BrowserKey` | `keys` (space-separated combos such as `ctrl+a Backspace`), `repeat` | key events to the focused element; action |
| `BrowserScroll` | `direction`, `amount`, `ref`, `x`, `y` | wheel scroll (page or the element under a point) or `ref` into view; reports the scroll position; action |
| `BrowserScreenshot` | `full_page`, `ref` | image block (PNG viewport/element, JPEG full page cut at 12000 px), scaled to ≤1568 px; read-only |
| `BrowserEval` | `expression`, `timeout` (ms, ≤60000) | JavaScript in the page's main world (top-level await), JSON result cut at 20000 characters, untrusted; asks on every site unless `BrowserEval` / `BrowserEval(domain:...)` is allowed |
| `BrowserTabs` | `action` (`list` \| `new` \| `switch` \| `close`), `tab_id`, `url` | tab ids `t1`...; list is read-only |
| `BrowserConsole` | `level`, `pattern`, `limit` (≤200), `clear` | console messages, exceptions and browser log entries of the active tab (last 500 kept); read-only |
| `BrowserNetwork` | `filter`, `type`, `status` (`failed` \| `error` \| `2xx`...), `limit`, `clear` | requests of the active tab (last 500 kept), no headers or bodies; read-only |
| `ComputerApps` | `installed` | the machine's apps with their tier and whether they have access, windows of those that do, missing OS permissions; read-only. Computer tools are offered only while the device-local switch is on and the driver can do what they need (packages/client/computeruse) |
| `ComputerAccess` | `apps` (ids or names, ≤20), `reason` | shows the access card and waits; the user approves each app for the session, at the tier the active security profile gives it (device-local: Strict by default, `computeruse/profile.go`). Blocked apps are not offered. The grant is the permission: the engine does not ask on each action |
| `ComputerScreenshot` | `app`, `window_id` | image block (JPEG, ≤1568 px) of one window of a granted app; later coordinates are its pixels; read-only |
| `ComputerClick` | `app`, `x`, `y`, `button`, `count`, `modifiers` | checks grant, tier, front app and the app under the point on every call; click tier: plain left clicks only |
| `ComputerDrag` | `app`, `from_x`, `from_y`, `to_x`, `to_y` | both ends must be on the app; full tier |
| `ComputerScroll` | `app`, `x`, `y`, `dx`, `dy` | lines; click tier and up |
| `ComputerType` | `app`, `text` | refused in a secure field; full tier |
| `ComputerKey` | `app`, `keys` (space-separated combos), `repeat` | combos that reach past the app (system search, app switching, log out) are refused; full tier |
| `ComputerActivate` | `app`, `window_id` | brings a granted app or window forward, starting it if needed; any tier |
| `ComputerFind` | `app`, `query`, `role`, `limit` (≤200) | accessibility tree of the window of the last screenshot, positions in its pixels, wrapped in `<untrusted-app-content>`, secure values never returned; read-only |
| `ComputerMenu` | `app`, `path` | an item of the app's menu bar, not the system menu; full tier |
| `ComputerBatch` | `app`, `steps` (≤30; `click` \| `drag` \| `scroll` \| `type` \| `key` \| `wait` \| `screenshot`) | each step passes all the checks of its tool; the first refusal ends the batch |
| `DemoRecording` | `recording_id`, `screenshots` (step numbers, ≤6) | a demo the user recorded in this session (computeruse/recording.go): steps as text in `<untrusted-recording>`, screenshots (secure fields blanked) as image blocks marked `device_only`, which never leave the machine; read-only. Offered with the computer tools. The model cannot start or stop a recording |
| `DemoSkillSave` | `recording_id`, `name` (kebab-case, new), `description`, `body`, `scope` (`project` \| `personal`) | shows the review card (`DemoSkillReviewRequested`) and waits; the user may edit the SKILL.md and the scope, save or discard with a note. Writes `.harness/skills/<name>/SKILL.md` or `~/.harness/skills/<name>/SKILL.md` only when saved, never over an existing file. The card is the permission: the engine does not ask (deny rules and plan mode still apply) |
| `SimulatorList` | `all` | the iOS Simulators of this Mac through `xcrun simctl`, booted first; read-only. The Simulator* tools are offered only where Xcode is (packages/client/simulator) |
| `SimulatorBoot` | `device` | boots and waits (`simctl bootstatus`), headless |
| `SimulatorInstall` | `device`, `app_path` | installs a `.app` built for the simulator |
| `SimulatorLaunch` | `device`, `bundle_id`, `args`, `restart` (default true) | `simctl launch`, returns the pid |
| `SimulatorScreenshot` | `device` | image block (JPEG, ≤1568 px) marked `computer_use`; later coordinates on that device are its pixels; read-only |
| `SimulatorTap` | `device`, `x`, `y`, `duration_ms` | through SimulatorKit's HID client in the computer use helper, not the user's mouse |
| `SimulatorSwipe` | `device`, `from_x`, `from_y`, `to_x`, `to_y`, `duration_ms` | one finger |
| `SimulatorType` | `device`, `text`, `keys` | hardware keyboard events (US layout), the rest pasted through `simctl pbcopy`; no password field check on the device |
| `SimulatorButton` | `device`, `button` (`home` \| `lock` \| `side_button` \| `siri` \| `apple_pay`), `duration_ms` | a hardware button. The Simulator* actions go through the permission engine as any tool: they ask unless a rule (such as `Simulator*`) allows them |
| `BrowserWait` | one of `text`, `text_gone`, `selector`, `url`, `navigation`; `timeout` (ms, ≤60000) | a timeout is a normal result; read-only |
| `ListMcpResources` | `server` | offered only while an MCP server of the session has resources; read-only. Its entries have a `uri`, or a `uriTemplate` to fill in |
| `ReadMcpResource` | `server`, `uri` | offered with `ListMcpResources`; read-only. A deny rule on the server or on `mcp__<server>__read_resource` refuses it |
| `McpAuthenticate` | `{}` | template of `mcp__<server>__authenticate` for a remote MCP server that needs authorization; `{{server}}` in the description is filled by the client |

The execution semantics are implemented by the client and must match these descriptions.

## Per-model overrides

`overrides/<glob>/` mirrors the layout above. `<glob>` is matched (case-insensitive, `*` and `?` wildcards; write `@` for `*` in directory names, since Windows forbids `*`)
against the model alias **and** the upstream model id, e.g. `overrides/gpt-@/`, `overrides/deepseek-@/`,
`overrides/claude-sonnet/`.

- Every matching override directory is applied on top of the base files, from least to most specific
  (fewer wildcards and longer literal text = more specific); an exact alias match wins last.
- A file in an override replaces the file with the same relative path, or adds it (a new section, tool or reminder).
- An **empty** file deletes the base file (e.g. an empty `tools/Grep/description.md` removes the Grep tool for that model).
