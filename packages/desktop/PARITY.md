# Desktop parity review

Use this procedure for every flow in [the migration plan](PLAN.md). The coordinator owns discovery. Never wait for the user to enumerate defects. This document does not authorize implementation or starting workers during a pause.

## Dispatch and ownership

1. Pin the Tauri build, corresponding legacy revision and GPUI base SHA. Inventory every desktop entry point from legacy pages, sidebar, menus, shortcuts, panel registrations and tool contributions. Walk each path through dismissal and return. Add a row per transition to the run ledger, including missing GPUI paths. The initial queue below is only a starting point.
2. Assign an investigator to reproduce each transition on both clients, read its source and record the first divergence. Assign one writer per file and one owner per shared primitive. Investigators can work concurrently. Serialize control of the same display, performance runs and integration. Use isolated worktrees for concurrent edits.
3. Group failures by demonstrated cause. Resolve shared controls, theme and layout before dependent screens. Give waiting workers independent reference or regression coverage tasks. Recheck every consumer after a shared change. Keep unresolved rows open across handoffs.
4. Once fixes are authorized, the writer adds a failing regression, makes one bounded change and reruns the test and paired flow. Separate structural work. An independent reviewer replays from the task steps without relying on the writer's verdict. Return failures with the first divergent step and evidence.
5. Integrate accepted changes serially into PR #14 on `feat/v1.1.0`. Inspect the staged paths, commit atomically and push immediately. Confirm the remote SHA before the next commit. Replay impacted flows on the clean integrated build. Reopen affected rows if dependencies changed. Check the final tree without discarding unrelated edits.

## Initial investigation queue

All rows start **unverified**. Reports and GPUI screenshots identify scenarios to reproduce. Derive expected geometry and behavior from running Tauri and its matching source. Paths start at `../legacy/web/app/components/` and `crates/shell/src/` unless specified.

| ID | Reference → native starting point | Replay and inspect |
|---|---|---|
| P0 Browser | `browser/Pane.vue`, `PreviewBar.vue` → `panes/browser.rs`, `panes/browser/{live,surface,viewport}.rs` | Run the latency protocol below first. Check address focus, navigation, typing, scroll, resize, tab switch, background, disconnect, resume and close. |
| P0 Theme | `../themes/`, `../assets/css/main.css`, `../composables/settings/useAppearance.ts` → [theme](crates/ui/src/theme.rs) | Switch while a menu, modal and split pane are open. Inspect existing and newly mounted controls, text, icons, borders, radii, semantic colors and selection. Restart and check persistence. |
| P0 Layout | `pane/Host.vue`, `pane/Layout.vue` → `page.rs`, `pane.rs`, [shared pane](crates/ui/src/pane.rs) | Collapse sidebar, resize through breakpoints, split and rejoin, scroll to both ends. Measure available width, clipping, sticky areas, nested scroll ownership and last reachable action. |
| P0 Settings | `settings/Modal.vue`, `settings/Page.vue` → `panes/settings_dialog.rs`, `panes/settings.rs` | Open from the gear over a scrolled Inbox. Compare section rail width against the 200 px desktop rule, section switching, mode selection, compact layout, focus containment, Escape and restored scroll. |
| P1 Inbox | `inbox/Page.vue` → `panes/inbox.rs` | Mix short and long cards, pending decisions and failures. Check widths, gaps, wrapping, filter counts, expand, mark read, open, return and load more without footer occlusion. |
| P1 Extensions | `extensions/{Page,Toolbar,ConnectorTable,Detail}.vue` → `panes/extensions.rs` | Switch category, search, clear, open a disconnected connector, close, refresh and retry. Measure search placement, row alignment, status, actions and focus. |
| P1 Scheduled | `scheduled/{Page,Modal}.vue` → `panes/scheduled.rs` | Start empty, switch to templates, open a template and manual form, cancel, then load populated data. Check clock clipping, help text, overlap and scroll. |
| P1 Artifacts | `artifacts/{Page,Preset,Viewer,Pane}.vue` → `panes/artifacts.rs` | Enter from sidebar and session separately. Check destination, presets, filters, grid/list, preview fallback, hover, menu, open and back. Measure columns, crop and retained position. |
| P1 Shell | `session/Title.vue`, `pane/Host.vue` → `navigation.rs`, `sidebar.rs`, `header.rs` | Compare More contents and order, active tab, overflow, keyboard navigation, close, history and restored focus. |
| P1 Session | `session/Chat.vue`, [brand mark](../legacy/web/modules/ui/components/brand/mark/Mark.vue) → [mark](crates/ui/src/mark.rs), [transcript](crates/transcript) | Open a slow session, stream text and tool calls, scroll away, cancel, retry and reconnect. Compare loader paths, timing, placement, composer visibility and scroll anchoring. |

## Paired replay

- Use disposable, resettable data and the same backend revision, account permissions, ordering, clock, network conditions and content in both clients. Never act on real pending approvals or publish private captures. Document how to reset between runs.
- Record OS, display, refresh rate, scale, window content bounds, sidebar and split widths, font, zoom, theme ID, locale, focus, pointer and scroll offset. Start at 1440 × 900 logical points at 2× where supported. Repeat at the smallest supported window and immediately on both sides of each relevant breakpoint. Record actual bounds.
- Trace Vue markup through shared controls, computed styles, stores, events and RPC effects. Record file and line references. For each action compare destination, visible state, keyboard behavior, focus, side effects and return path. Cover loading, empty, populated, long text, error, retry and offline where reachable. Record why any state is inapplicable. Isolate confirmed legacy bugs with evidence and a separate decision.
- Exercise light, dark and system transitions and English, Russian and Simplified Chinese. For shared styling, enumerate every shipped theme ID and check consumers live. Compare hover, pressed, selected, disabled and keyboard focus. Freeze deterministic animation phases for pixels and record motion separately.
- Store sanitized evidence under ignored `target/parity/<flow>/<run>/<state>/`. Save `tauri.png`, `before.png`, `after.png`, action log, build IDs and measurements. Capture full content at native resolution and matching component rectangles. Do not resize, align away offsets, hide regions or replace the reference with GPUI output.

From a state directory with ImageMagick 7 installed, run each comparison separately.

```sh
magick identify -format '%f %wx%h %[colorspace]\\n' tauri.png before.png after.png
magick compare -metric AE tauri.png before.png before-diff.png
magick compare -metric AE tauri.png after.png after-diff.png
```

Reject unequal sizes or incompatible color profiles before comparison. Record changed pixel counts and inspect both maps at 100%. Exit 1 means differences, higher values indicate tool failure. Measure bounding boxes, baselines, spacing, colors and radii in each affected region. Only zero changed pixels supports an exact match. Keep rasterization differences visible and labeled. Missing pairs, tools or window access block pixel verification.

## Browser latency protocol

Use a release Tauri build and the optimized GPUI binary printed by `bash scripts/native-bundle.sh --release` from this package. Verify the running executable and PID. Stop concurrent builds and profiling by other workers. Use the same browser service, fixed local scrolling page with an input and click counter, viewport, stream settings and network. Reset the page for each run.

1. Measure cold open to first usable frame separately. Warm up each client once. Alternate clients for three or more runs each. Record 10 seconds idle, 10 seconds continuous scrolling, 20 keystrokes and 10 clicks with visible feedback, 10 seconds of resize, then 10 seconds hidden and a return. Repeat with the browser closed while scrolling the shell.
2. Use Instruments Time Profiler and Animation Hitches or equivalent presentation traces. Save raw traces and input timestamps. Correlate input, dispatch, remote response, frame arrival, decode, upload and presentation by frame ID on a common clock where available. Mark missing spans unknown. Measure end-to-end input to visible change independently with a synchronized recording if needed.
3. Report per-run input-to-present p50/p95, frame interval p50/p95/p99, worst stall, missed display deadlines, unique remote frames, duplicates, queue depth, CPU and memory. Separate the source cadence from host presentation. A display interval is 1000 / Hz ms. A 30 Hz stream cannot establish a 30 Hz shell limit.
4. Compare before and after against Tauri per action, including run spread. Investigate repeatable regressions, growing backlog and hidden activity. If results are noisy, repeat under controlled load. Require reviewer reproduction of recovery and no reproducible regression before passing. A screenshot or perceived FPS cannot establish latency.

## Review and handoff

Copy one record per transition into the coordinator's local ledger. Mark each dimension independently as UNVERIFIED, FAIL, BLOCKED or PASS. Only the reviewer can mark VERIFIED after all applicable dimensions pass on the integrated revision.

```text
Flow ID / transition / priority / dependency IDs
Investigator / writer / reviewer / exclusive paths
Tauri build + source lines / GPUI base + candidate + integrated SHA
Fixture reset / environment / exact actions / expected result per step
First divergence / evidence directory / suspected owner / confirmed cause
Regression test red → green / commands and results / affected consumers
Behavior / pixels / performance / architecture / integration
Reviewer replay / remaining differences / blocker / next owner and action
```

Reject duplicate controls, copied theme values, theme arguments threaded through components, display text as localization keys, feature coupling and render-time requests. Verify one theme store, local state ownership, declarative module registration and a working fallback with the module absent. Test a shared primitive once and each distinct consumer flow separately.

Run the applicable [desktop CI commands](../../.github/workflows/desktop-native.yml) from the documented working directories, including architecture, localization, formatting, Clippy, tests, builds and feature combinations. Attach failures and distinguish pre-existing failures with a base run. A green build alone leaves the replay dimensions unverified.
