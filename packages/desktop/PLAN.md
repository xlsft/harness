# Harness desktop migration to GPUI

Build one usable session end to end before porting the rest of the interface. Keep the Go agent and its protocol. A new tool presentation should require only its own module, tests and one entry in the desktop build. Removing it must leave a readable transcript and working permission controls.

The migration is underway in [v1.1.0](https://github.com/xlsft/harness/pull/14). It does not switch the shipping client. Start [the future Nuxt 5 client](#handoff-to-web) after the desktop contracts have been exercised.

## Implementation status

The [development client](README.md#gpui-development-client) runs GPUI with a Go sidecar. It supports sign-in, session navigation, replay, message submission, model and effort selection, attachments, dictation and permission prompts. The [application](app/src/lib.rs) installs optional tool presentations. The [pane registry](crates/shell/src/panes/mod.rs) declares titles, routes, icons, presentation, session scope and constructors. The [settings dialog](crates/shell/src/panes/settings_dialog.rs) mounts over the current destination and leaves its history intact.

| Area | Available in the development build | Remaining acceptance work |
| --- | --- | --- |
| Sessions and workspace | Virtualized history, nested splits, draggable panel headers, text selection, goal controls, SSH host selection and session export | Compare reconnects, restored layouts, very long histories and streaming under load |
| Content and tools | Files and Markdown previews, changes and inline reviews, browser, terminal, simulator, task and agent panels | Compare keyboard focus, external integrations and permission failure paths |
| Pages | Artifacts, extensions, knowledge, inbox, issues, schedules and attempt comparisons | Verify back and forward navigation, embedded previews and authorization changes |
| Settings | Account, usage, sandbox, memory, speech, device preferences, providers and diagnostics in one modal | Compare every nested form, keyboard interaction, palette and account policy |
| Localization | Shared [message IDs](crates/locales/src/en.json) for English, Russian and Simplified Chinese, localized settings search and native menus | Verify text fitting, accessibility and switching languages in every mounted view |

The release still uses Tauri. Keep the cutover gated on the scenarios below. A working pane or tool card covers only part of its workflow.

The first visual baseline is the running Tauri window on macOS at 1440 × 900 logical pixels. [Layout tests](crates/shell/tests/layout.rs) check the new-session view and a narrow window. Require matching screenshot pairs at the same scale, appearance, locale, content and focus before accepting pixel parity.

### Interaction checks

- Run `bash scripts/native-bundle.sh --release` for interactive comparisons. Measure frame times while scrolling the same conversation in both clients. Record viewport, scale, fixture and build profile with each result.
- Compare [sidebar destinations](../legacy/web/app/components/web/Workspace.vue) and [settings](../legacy/web/app/components/settings/Modal.vue) before changing the navigation registry. Verify that opening the gallery replaces the conversation, while opening settings preserves the page underneath.
- At 1440 × 900, verify the 920 × 680 settings window from the account menu, the keyboard and a direct link. Escape must return focus to the draft. Check the same transitions at narrow widths.
- Check first submission, replay, rejected navigation and reconnect. The shared [animated mark](crates/ui/src/mark.rs) stays visible until replay catches up. Verify that the previous session's controls cannot be activated during navigation.
- Run [architecture checks](scripts/check-architecture.py) to catch palette parameters, stored colors typed as a theme, and invalid module dependencies. Views resolve the shared palette when drawing. Cache source data independently of palette-dependent runs and invalidate affected runs on appearance changes.

## Original migration baseline

| Evidence | Decision |
| --- | --- |
| [Tauri config](src-tauri/tauri.conf.json), [dev script](scripts/ui-dev.sh), [desktop CI](../../.github/workflows/desktop.yml) | Desktop serves or bundles Nuxt from legacy/web. Add a separate Cargo entry point alongside src-tauri. Keep the existing dev, build and update paths working until cutover. |
| [Shell](src-tauri/src/lib.rs), [platform bridge](../legacy/web/modules/platform/desktop.ts), [link rules](README.md) | Reuse process behavior and extract portable Rust logic with characterization tests. Replace Tauri commands with native adapters. Never run two sidecars for one app instance. |
| [AgentService](../../proto/harness/agent/v1/agent.proto), [Buf generation](../../buf.gen.yaml), [transport](../legacy/web/modules/rpc/runtime/connect.ts) | Current generation targets Go and TypeScript. Prove Rust interoperability against the existing sidecar before choosing a client library. |
| [Session lifecycle](../legacy/web/app/lib/session/streams.ts), [subscription](../legacy/web/app/lib/session/subscription.ts), [tests](../legacy/web/test) | Use event traces and observable outcomes as the migration specification. Keep recovery outside the view lifecycle. |
| [Pane definitions](../legacy/web/app/lib/panes/registry.ts), [tool rendering](../legacy/web/app/components/transcript/tool/Call.vue), [labels](../legacy/web/app/utils/tools.ts), [actions](../legacy/web/app/composables/transcript/useToolHeader.ts) | Panes already declare metadata. Tool decisions span multiple files. Move each tool's matching, labels, grouping, body and actions together. |

Use the running desktop as the behavior reference and the [artboards](../../docs/design/ui/README.md) for visual comparisons. Record discrepancies before changing behavior. Separate desktop, browser-only and editor-only cases in the parity checklist.

## Boundaries

The Cargo workspace lives under this directory. Use crates for dependency boundaries and ordinary Rust modules inside them. Split heavy optional integrations into separate crates as needed.

| Owner | Responsibility | Allowed dependencies |
| --- | --- | --- |
| wire | Generated messages, service descriptors and request types | Protobuf runtime |
| session | Ordered replay, turn state, pending requests, tool correlation, named agent operations and connection interfaces | wire |
| transport | Connected service, auth headers, cancellation, stream recovery and socket tickets | session interfaces, wire, network runtime |
| platform | Process supervision, credentials, OS dialogs, links, permissions, clipboard, updates | OS libraries and narrow host interfaces |
| ui | Tokens, text input, lists, buttons, menus, dialogs, focus and accessibility | GPUI and localization primitives |
| workspace | Window layout, typed contribution points, action dispatch and generic transcript | session, ui, GPUI |
| features/* | One feature's declarations, own store, views, translations and tests | Public workspace contracts, session, ui and required generated services |
| app | Construct adapters, install the selected modules, create windows and shut down | Concrete implementations |

Only app knows the full set of modules. Keep feature crates independent of siblings. Expose a small typed operation when one needs another, such as opening a file at a line. The provider registers the handler. The caller gets availability and a result. Missing providers disable the action with a translated reason. Reject dependency cycles in CI. Avoid a global service locator, shared mutable feature state or a string event bus.

- A store owns reads, mutations, deduplication and invalidation. Resolve the active service per action. A creator edits a fresh generated request or a private copy. Keep wire presence, explicit deletion, oneofs, enums and 64-bit values. Derive labels at render time.
- Keep session state usable in headless tests. Share one session reader across windows. Give each window its own GPUI entities for layout, focus and selection. Keep draft ownership explicit per session. Drop subscriptions and cancel view work on close without interrupting an agent turn.
- Perform I/O and expensive parsing off the UI thread. Apply ordered batches on the UI thread through live entity handles. Bound queues, apply backpressure and coalesce redraws only. Virtualize long histories with stable keys and preserve scroll position during replay.
- Keep transport and process handles out of feature views. A feature receives only the operations it needs. Modal state, submission locks, feedback and retry belong to the action owner.

## Declarative modules

Start with typed Rust declarations compiled into the app. Add each contribution type with its first consumer. A module can contribute tool presentations, transcript blocks, commands, key bindings, composer items, panes, routes, status items and settings sections. Each contribution has a stable namespaced ID. Reference commands by typed action so menus, shortcuts and buttons use the same eligibility and execution rules.

Illustrative declaration inside the Bash module, with local function references. This is a proposed API.

```rust
ToolPresentation {
    id: "shell.bash",
    matches: Exact("Bash"),
    icon: Icon::Terminal,
    title: bash_title,
    group: command_group,
    body: render_command,
    actions: &[
        Action::new(BackgroundToolCall, running_local_call),
        Action::new(InterruptTurn, interruptible_turn),
    ],
}
```

1. At startup validate unique IDs, exact names, family prefixes, shortcut scopes and required handlers. Resolve exact name first, then longest matching prefix such as `mcp__`, then the built-in generic card. Reject ambiguous matches regardless of registration order. Sort visible items by declared order and stable ID.
2. Index generated events by session, log and `tool_use_id`. Merge the assistant tool reference, `ToolCallStarted`, title updates and `ToolCallFinished` into one timeline position. Keep references to the original messages. A card may mount after completion or during replay.
3. The generic row owns expansion, selection, status, errors and accessible controls. Pass the same presentation to compact, grouped and expanded rows. Only the Bash module interprets command input and structured stdout/stderr. For missing or malformed JSON, show the summary and bounded content as plain text. Never execute output.
4. The task operation sends `BackgroundToolCall` only for a running local Bash call. Follow the returned event's background task ID and reason. Stop on the foreground card interrupts the turn. Stopping an existing task uses `StopTask`. Keep user-initiated shell commands distinct. Recheck eligibility on dispatch and suppress duplicate submissions.
5. Keep permission, question and plan decisions in the core session flow. No renderer can approve a request. An unknown tool, disabled module or unavailable pane must never prevent a reply.

**Proof of independence.** Add Read with an optional file action and Edit with a diff body without changing Bash, session reduction or transcript dispatch. Build with each omitted. Replay the same trace in all builds and compare timeline order, terminal states and pending requests. Run duplicate-registration tests in both orders. Restore a saved layout with a missing pane without discarding other panes.

External [plugin UI](../../docs/design/plugin-ui.md) is a separate trust boundary. Preserve client approval, policy, sandbox, versioned messages and per-capability prompts. Prototype isolated HTML hosting for plugins and visuals early. Deny access to sidecar credentials and native APIs. Keep the existing client available until isolation and interaction tests pass.

## Delivery order

### 0. Retire integration risks in parallel

- [ ] **Native window.** Pin a tested GPUI revision and toolchain. Build a macOS window with selectable scrolling text, multiline input, IME composition, paste, shortcuts, theme changes and keyboard focus. Verify accessibility and both release architectures. Record unsupported host combinations.
- [ ] **Wire.** Add reproducible Rust generation from the existing proto tree, including imported messages. Commit generated output and check regeneration in CI. Exercise Initialize, ListSessions, Subscribe and cancellation against a real authenticated loopback sidecar. Verify error mapping and stream termination. If a library cannot speak the existing protocol, isolate the adapter in transport.
- [ ] **Host.** Test whoami, managed server selection, browser login, cancellation, logout, serve readiness, crash recovery and quit cleanup with an isolated HARNESS_HOME. Keep the random bearer token private. Check deep links received before login and verify prompts remain unsent.
- [ ] **Parity.** Capture sanitized event fixtures and expected outcomes from legacy tests. Keep scripted responses under test/fixtures. Record baseline launch time, first usable transcript, scrolling and memory on a fixed long session. Probe isolated plugin rendering, terminal and browser surfaces before promising parity.

Merge the window, wire and host paths into a runnable development build as soon as a signed-in user can open an existing session. Do not wait for a complete UI kit.

### 1. Ship a usable development loop

- [ ] List, create and reopen a session with folder selection. Send text, stream an answer, interrupt, queue and withdraw a message. Render Markdown, generic tools, permission, question and plan requests. Restore the draft and selection after switching sessions.
- [ ] Subscribe with control messages. Resume from the last applied seq. On log_id change discard the old projection and replay from zero. Reconcile with the post-replay session snapshot. Handle 15-second heartbeats, silence, bounded retries and clean read-only remote EOF. Reject late results after endpoint changes. Never replay a mutation on reconnect.
- [ ] Install Bash, Read and Edit through the registry. Test backgrounding, error, interruption, unknown MCP tools and removal as described above.

Exit when a real turn survives disconnect and reopening without duplicated text, actions or prompts. Port cases from subscription, streamRecovery, session.requests, session.turn, reducer and backgroundTool tests.

### 2. Expand by independent user workflows

Each row can proceed independently after its listed dependency. Deliver a working path with its tests before starting another. Track every legacy route, settings section and gated action against a named scenario.

| Track | Depends on | Acceptance scenario |
| --- | --- | --- |
| Navigation and history | Session list | Search, group, pin, rename, archive, resume, branch and rewind. Restore tabs, unread state and deep links. |
| Composer and media | Input and turn flow | Select model, effort, mode and context. Use slash commands, mentions, files, images, dictation, read-aloud and shell mode. Recover failed sends. |
| Transcript | Registry | Render code, math, media, references, notices, grouped calls and structured results. Copy, select and expand without losing scroll position. |
| Workspace | Pane declarations | Split, drag, resize, close and restore panes. Navigate tasks, todos, subagents, workflows and side chat during a running turn. |
| Files and VCS | Workspace and host dialogs | Browse files, review patches, annotate, open externally, manage worktrees and create a pull request. Inspect artifacts and visuals. |
| Interactive hosts | Workspace and socket adapter | Reconnect terminal, browser, previews and simulator with fresh tickets where required. Test resize, paste, computer permissions and recording. |
| Remote work | Connection lifecycle | Switch local, SSH and cloud hosts, manage CloudHost and relay, move sessions and distinguish controllable from read-only history. |
| Extensions | Registry and trust checks | Manage MCP, skills, plugins, hooks, ACP and user tools. Verify denied permissions and revoked access with a pane open. |
| Projects and automation | Routes and session actions | Exercise inbox, issues, trackers, knowledge, schedules, attempts, project runs, imports and notifications. |
| Settings and account | Host and generated services | Verify sign-in, providers, local models, appearance, language, memory, sandbox, limits, usage, integrations, enterprise policy, users, audit, diagnostics and updates. |

### 3. Cut over safely

- [ ] For each track compare the same scenarios in both clients. Test loading, empty, failed, offline and retry states, translated domain errors, long text, narrow windows, both themes, keyboard navigation, focus restoration and destructive confirmations.
- [ ] Run Cargo formatting, Clippy with warnings denied, workspace tests, minimal and full feature builds, real sidecar integration and packaged smoke tests. Add module dependency checks. Run affected Go, proto and legacy checks when their boundaries change. Compare performance with phase 0 on the same hardware.
- [ ] Verify migration of preferences, drafts and layout from existing storage without overwriting a rollback copy. Check URL registration, single-instance behavior, quit during active work, OS permissions, signing, notarization, installer and upgrade from the last published build. Verify recovery to the previous signed build.
- [ ] Change dev scripts, CI, version stamping and release packaging only after parity review. Preserve the old update path until installed clients can upgrade. Document user-visible changes in release notes. Retire Tauri separately after validating the upgrade. Keep legacy/web for its remaining consumers.

## Handoff to web

Create packages/web on Nuxt 5 in a separate phase. Reuse protobuf sources, sanitized traces, expected outcomes, contribution IDs, design tokens and the parity checklist. Implement browser-native modules with generated TypeScript, Pinia owners, Nuxt components and the existing RPC, platform and localization boundaries. Test browser auth, relay, web chat and editor integration separately. Share behavior through contract tests without coupling either renderer to the other's runtime.
