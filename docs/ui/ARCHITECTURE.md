# Harness UI architecture

[Open the full-size review map](architecture.svg) · [Explore a file](dependencies.html) · [Find the owner](#find-the-owner) · [Full dependency tree](#full-dependency-tree)

[![Harness UI review map covering host startup, transport calls and replies, routes, panel registration, settings, message delivery and dependency counts](architecture.svg)](architecture.svg)

## Read the review map

Open the SVG at its original size and zoom into the numbered sections. Paths start at [packages/legacy/web](../../packages/legacy/web).

| Section | Review question | Trace in the source |
| --- | --- | --- |
| 01 · Startup | Which host selects the active client? | [app.vue](../../packages/legacy/web/app/app.vue) chooses a platform. [Desktop startup](../../packages/legacy/web/app/composables/platform/useDesktopStartup.ts) resolves the native endpoint. [Session initialization](../../packages/legacy/web/app/lib/session/connection.ts) can resume an existing SSH tunnel. |
| 02 · Requests and replies | Who owns the live handle after a store call? | [Browser](../../packages/legacy/web/app/composables/browser/useSessionBrowser.ts) registers frame and state callbacks. [Terminal tabs](../../packages/legacy/web/app/composables/terminal/useTerminalTabs.ts) own selection and creation. [Terminal view](../../packages/legacy/web/app/components/terminal/View.vue) owns the socket listeners. |
| 03 · Composition | Where does a route, panel or settings section enter the view? | [Pages](../../packages/legacy/web/app/pages), the [panel metadata](../../packages/legacy/web/app/lib/panes/registry.ts), [lazy views](../../packages/legacy/web/app/lib/panes/views.ts) and [settings section selection](../../packages/legacy/web/app/components/settings/Page.vue) are separate entry points. |
| 04 · Runtime handoffs | How does one feature change another without importing its implementation? | Compare the [route query](../../packages/legacy/web/app/composables/settings/useSettingsModal.ts), a [consumed quote](../../packages/legacy/web/app/composables/composer/useQuoteRequests.ts), a [terminal request](../../packages/legacy/web/app/composables/terminal/useTerminalRequests.ts) and a [stream-driven target](../../packages/legacy/web/app/composables/panes/useShow.ts). |
| 05 · Send and replay | Which operation confirms receipt and which event updates history? | [Composer](../../packages/legacy/web/app/components/composer/Frame.vue) submits through the [session outbox](../../packages/legacy/web/app/lib/session/outbox.ts). [Connect](../../packages/legacy/web/modules/rpc/runtime/connect.ts) returns an RPC result independently of [subscription callbacks](../../packages/legacy/web/app/lib/session/subscription.ts). The ordering shown is one possible execution. |
| 06 · Feature matrix | How many files in a feature directly depend on a store or shared control? | Follow blank cells through composables in the explorer. A direct type reference also counts. |
| 07 · Layer matrix | What is the reach of a change? | Read across a row for outgoing edges and down a column for incoming edges. A pair of files counts once even if it shares multiple symbols. |

### Locate a runtime interaction

Section 04 groups related paths on the same sheet. Search the standalone SVG for a group number or a source identifier. Each group repeats the four column headers so a reviewer can follow one operation at full zoom.

| Group | Start here for |
| --- | --- |
| 04.1 | Startup, transport, stream recovery and shared state |
| 04.2 | Navigation, session creation, selection and metadata |
| 04.3 | Messages, tool output, inbox actions and approvals |
| 04.4 | Browser, terminal, files, simulator, side chat and previews |
| 04.5 | Project boards, code review, scheduled work and knowledge |
| 04.6 | Accounts, user access, policy, audit and spending |
| 04.7 | Models, provider configuration, pricing and speech |
| 04.8 | Machines, remote connections, code hosts and extensions |
| 04.9 | Settings controls, preferences and imports |

### Follow a handoff

Section 04 shows runtime communication, including events and shared state that an import graph cannot express. The file explorer shows static dependencies. Use both views to check what an edit can affect.

| Interaction | Sender and receiver | Ownership check |
| --- | --- | --- |
| Refresh a workspace | [Panel](../../packages/legacy/web/modules/ui/components/layout/panel/Panel.vue) emits an intent. [Diff](../../packages/legacy/web/app/components/diff/Pane.vue) binds a read and [Visual](../../packages/legacy/web/app/components/visual/Pane.vue) changes the replay nonce. | Keep busy, disabled and hidden states independent. A replay does not need a transport. |
| Answer a plan | [Plan](../../packages/legacy/web/app/components/transcript/request/Plan.vue) submits through [request actions](../../packages/legacy/web/app/lib/session/requests.ts). A matching event reaches the [reducer](../../packages/legacy/web/app/lib/session/reducer.ts). | Distinguish RPC completion from resolution of the pending request. |
| Run a code block | [Commands](../../packages/legacy/web/app/lib/session/commands.ts) register the UUID before dispatch. [ProsePre](../../packages/legacy/web/app/components/prose/ProsePre.vue) uses that identity to find inline output. | Replay should render one result for the same UUID. |
| Authorize a service | [Settings](../../packages/legacy/web/app/composables/settings/useConnectionAuthorization.ts) and [MCP](../../packages/legacy/web/app/composables/extensions/useConnectorSignIn.ts) share [action cancellation](../../packages/legacy/web/app/composables/connections/useConnectionActions.ts). | The service chooses the polling interval. Closing a view cancels pending waits and suppresses late responses. |
| Accept a snapshot | [Session lifecycle](../../packages/legacy/web/app/lib/session/lifecycle.ts) orders successful reads by resource for [the store](../../packages/legacy/web/app/stores/session.store.ts) and [options](../../packages/legacy/web/app/lib/session/options.ts). | Overlapping polls may finish in either order. A failed refresh does not erase a usable snapshot. |

### Extend a workspace panel

[PaneHost](../../packages/legacy/web/app/components/pane/Host.vue) binds layout, full-screen navigation and close controls to the selected panel. [UiPanel](../../packages/legacy/web/modules/ui/components/layout/panel/Panel.vue) places the title, tabs, actions and toolbar. A feature chooses the operation, captures the selection it belongs to and retires pending work when that selection changes. The [panel guide](app/components/pane/ARCHITECTURE.md) links the teardown tests.

| Interaction | What identifies the work? | What survives a change? |
| --- | --- | --- |
| [Edit a browser address](../../packages/legacy/web/app/composables/browser/useBrowserNavigation.ts) | Active tab in the current browser connection | An update for the same tab preserves typing. Switching tabs replaces the address. |
| [Ask a side question](../../packages/legacy/web/app/composables/sidechat/useSideChat.ts) | Local session, connection and selected chat | A late list preserves newly created tabs. Retired callbacks cannot close a replacement pane. |
| [Review a patch](../../packages/legacy/web/app/composables/review/useDiffComments.ts) | File, side, line text and hunk | A shifted line keeps its comment. An unmatched draft remains editable above the patch. |
| [Send simulator input](../../packages/legacy/web/app/lib/simulator/input.ts) | Device stream and captured pointer | Cancelling a gesture keeps the key batch. Detaching the stream discards both. |
| [Read an artifact](../../packages/legacy/web/app/composables/artifacts/useArtifactViewer.ts) | Artifact ID, version and connection | A version read keeps accepted metadata changes. A save dialog stays bound to its original file. |

### Trace a session through the store

The [store guide](app/stores/ARCHITECTURE.md) maps operations to regression tests and shows how to reproduce delayed responses.

| Question | Start here | Follow the result |
| --- | --- | --- |
| Who chooses the client? | [Connection startup](../../packages/legacy/web/app/lib/session/connection.ts) selects a transport and attaches SSH. | [Connection version](../../packages/legacy/web/app/stores/connection.store.ts) invalidates reads. [Object URLs](../../packages/legacy/web/app/lib/session/objects.ts) expire with their binding. |
| Who writes the model list? | [Session options](../../packages/legacy/web/app/lib/session/options.ts) orders reads from startup, focus and provider settings together. | [Device operations](../../packages/legacy/web/app/stores/device.store.ts) request a catalog-only update. A focus refresh can also reconcile the active model. |
| Which sessions stay live? | [Stream actions](../../packages/legacy/web/app/lib/session/streams.ts) reserve capacity for a new subscription. | [Subscription](../../packages/legacy/web/app/lib/session/subscription.ts) owns a single handle. [Replay](../../packages/legacy/web/app/lib/session/replay.ts) checks log identity before reusing a cursor. |
| Who retries after a client restart? | [History](../../packages/legacy/web/app/lib/session/history.ts) reopens an existing session. | [Lifecycle](../../packages/legacy/web/app/lib/session/lifecycle.ts) shares the promise per store and session ID. Each caller retries its original operation once. |
| What can be changed in a pane? | [UI kit](modules/ui/ARCHITECTURE.md) owns tabs, refresh controls and empty states. | [File commands](../../packages/legacy/web/app/composables/files/useFileCommands.ts) handle host-specific file actions. [Pull request editing](../../packages/legacy/web/app/composables/review/usePullRequest.ts) owns the draft and revision. |

### Follow session changes

- [Launch](../../packages/legacy/web/app/composables/session/useSessionLaunch.ts) sequences the initial send, host waiting and URL cleanup. [Creation](../../packages/legacy/web/app/lib/session/creation.ts) owns local insertion. [Navigation](../../packages/legacy/web/app/composables/session/useSessionNavigation.ts) handles an existing ID.
- [List reconciliation](../../packages/legacy/web/app/lib/session/list.ts) protects membership while [metadata](../../packages/legacy/web/app/lib/session/metadata.ts) resolves overlapping edits. [Sidebar grouping](../../packages/legacy/web/app/composables/session/useSidebarSections.ts) only changes presentation.
- [Turn state](../../packages/legacy/web/app/lib/session/turnState.ts) defines activity and pending requests. [Commands](../../packages/legacy/web/app/lib/session/turnActions.ts) check session and client identity before recovering a stream.
- [Device preferences](../../packages/legacy/web/app/lib/session/preferences.ts) sequence server snapshots. The [store guide](app/stores/ARCHITECTURE.md) walks through delayed responses and their expected outcomes.

### Trace a shared interaction

| Change | Shared behavior | What stays with the caller |
| --- | --- | --- |
| Add a provider | [Group](../../packages/legacy/web/app/components/settings/provider/Group.vue) indexes presets and creates the connection. [Connect](../../packages/legacy/web/app/components/settings/provider/Connect.vue) produces a draft. | Models supply the custom protocol editor. Search supplies the built-in status row. |
| Submit one of several actions | [useFormSubmission](../../packages/legacy/web/app/composables/forms/useFormSubmission.ts) locks all actions of one form and maps the latest error. | A [board editor](../../packages/legacy/web/app/components/issues/Editor.vue) checks deletion intent. The [device request controller](../../packages/legacy/web/app/composables/transcript/useDeviceRequest.ts) checks locality. |
| Resolve an API | [useSessionClient](../../packages/legacy/web/app/lib/session/client.ts) resolves the current client in the original window. | [Provider settings](../../packages/legacy/web/app/lib/providers/settings.ts) isolate delayed results across connection changes. The domain determines when a missing client is acceptable. |
| Change a numeric limit | [UiInput](../../packages/legacy/web/modules/ui/components/form/input/Input.vue) forwards browser constraints and preserves a string draft. | [Runner settings](app/components/settings/hosts/ARCHITECTURE.md) select units and convert only at submission. |

### Follow a store action

A component calls the public Pinia action. For a direct call, [bindOperations](../../packages/legacy/web/app/lib/operations.ts) looks up the service at invocation and invokes the selected method on its original receiver. The returned value can be a synchronous handle. Pinia stores explicitly list the operations they expose. A new transport method remains private until the owner selects it.

| Scenario | Owner | Rule to preserve |
| --- | --- | --- |
| Reconnect during permission lookup | [Access](../../packages/legacy/web/app/stores/access.store.ts) | Discard previous grants even when the same client object reconnects. |
| Schedule poll during a slow read | [Schedule](../../packages/legacy/web/app/stores/schedule.store.ts) | Join the pending read. A completed mutation starts a fresh one. |
| Open a plugin link | [Extensions](../../packages/legacy/web/app/stores/extensions.store.ts) | Reuse a row only for the requested folder. A fallback query leaves the visible list alone. |
| Change a usage report filter | [Usage](../../packages/legacy/web/app/components/settings/account/Usage.vue) | A superseded read cannot replace totals, errors or the active loading state. |

### Trace a settings change

| Starting point | Who owns the read? | What ends the operation? |
| --- | --- | --- |
| [Session fields](../../packages/legacy/web/app/composables/settings/usePreferenceFields.ts) | [Preferences](../../packages/legacy/web/app/stores/preferences.store.ts) shares a pending read until update or disconnect. | Only the submitted key accepts the reply. [Agent limits](../../packages/legacy/web/app/components/settings/sessions/Agents.vue) restore or accept five values together. |
| [Provider catalog](../../packages/legacy/web/app/composables/settings/useProviderCatalog.ts) | [Providers](../../packages/legacy/web/app/stores/providers.store.ts) retains presets for one connection and shares concurrent catalog reads. | A mutation forces a fresh list. A late result cannot replace a newer list in the view. |
| [Identity settings](../../packages/legacy/web/app/composables/settings/useIdentitySettings.ts) | Each section supplies its own reader. The coordinator loads role choices and checks access. | [SSO](../../packages/legacy/web/app/components/settings/identity/Sso.vue) refreshes after success and retains a rejected draft. |
| [Policy](../../packages/legacy/web/app/composables/settings/usePolicyForm.ts) | [Page](../../packages/legacy/web/app/components/settings/Page.vue) supplies the effective policy to the viewer. | The editor detaches lists before editing and builds the patch from the same field set. |

### Choose a lifetime for a shared control

| Scope | Reusable part | Responsibility of the feature |
| --- | --- | --- |
| Pending read | [createSharedRead](../../packages/legacy/web/app/lib/sharedRead.ts) | The store decides when to invalidate a read and whether its result is still current. |
| Single submission | [useSubmissionLock](../../packages/legacy/web/app/composables/forms/useFormSubmission.ts) | [Host settings](../../packages/legacy/web/app/composables/hosts/useHostSettings.ts) owns the token and refresh. [MFA](../../packages/legacy/web/app/components/settings/account/Mfa.vue) owns the selected action and code. |
| Boolean setting | [UiSettingsToggle](../../packages/legacy/web/modules/ui/components/layout/settings-toggle/SettingsToggle.vue) | The owner chooses an editable draft, immediate patch or device action. A disabled setting stays visible with its explanation. |
| Machine registration | [Registration](../../packages/legacy/web/app/components/settings/hosts/Registration.vue) | Hosts and runners supply audience fields, limits and extra configuration. |
| External agent | [ACP registry](../../packages/legacy/web/app/composables/settings/useAcpRegistry.ts) | The session owns agent data and probe refresh. The registry controller owns filtering and per-agent progress. |

### Shared rendering and module boundaries

The [architecture tests](../../packages/legacy/web/scripts/architecture/check.test.mjs) follow shared controls through helper modules, including type imports and Nuxt auto-imports. A path from the kit into application, store, platform or RPC code fails with the dependency chain. The locale runtime supplies translated labels. Feature components can reference RPC types directly. Runtime calls belong behind domain operations. Stores cannot import feature components or route pages directly.

The [Markdown block](../../packages/legacy/web/app/components/markdown/Block.vue) owns the MDC cache key, math options and streaming caret for transcripts, agent reports, side chat, files, artifacts and release notes. Each instance keeps its own key during streaming and remounts MDC when the math font changes. Global Prose components customize individual tags. See [block tests](../../packages/legacy/web/test/markdownBlock.test.ts).

The [pane host](../../packages/legacy/web/app/components/pane/Host.vue) combines layout metadata with the selected lazy view. Layout and persistence use the registry without importing the views. The [UI workflow](../../.github/workflows/ui.yml) runs [dependency checks](../../packages/legacy/web/scripts/architecture/check.test.mjs) after type checking. If a change introduces a cycle, follow the printed path and locate the contract or data owner that both sides need. The static check covers imports, type edges, Nuxt registrations and lazy imports discovered by the scanner. Runtime events are described separately in the interaction map.

### Inspect a change

Open [dependencies.html](dependencies.html) locally in a browser, or download the raw HTML file from GitHub first. Search for `app/components/app/Sidebar.vue`. The left column shows its consumers and the right column shows what it uses. Select a neighbor to recenter, filter by edge kind or follow the shortest path from Nuxt. Browser Back retraces your steps. All data is embedded.

For example, to review a change to the folder badge, follow `Sidebar.vue → useFolderProjects.ts → issues.store.ts`. The store reads projects and device bindings. The badge and the session group menu share [ancestor resolution](../../packages/legacy/web/app/lib/issues/folder.ts). Verify a direct binding, an inherited binding, a similarly named sibling folder and a connection change while the read is pending.

The [development guide](../../packages/legacy/web/README.md#development) covers running Nuxt and selecting a transport.

## From a protocol change to a screen

| Responsibility | Owner | What changes for a new procedure |
| --- | --- | --- |
| Define messages and methods | [Protocol](../../proto) and [Buf configuration](../../buf.gen.yaml) | Edit the service contract and run `buf generate` at the repository root. Commit the [generated TypeScript](../../packages/legacy/web/app/gen) with the contract. |
| Resolve a client | [RPC runtime](../../packages/legacy/web/modules/rpc/runtime/client.ts) | Connect creates methods from the descriptor. The cache key includes both transport and service. No registration per procedure is required. |
| Create a request | [Environment store](../../packages/legacy/web/app/stores/environment.store.ts) | A domain action reads the current client and supplies a typed object. A folder change checks the connection version before reopening a session, even if the same client reconnects. |
| Adapt a form | [Image editor fields](../../packages/legacy/web/app/lib/images/types.ts) and [store](../../packages/legacy/web/app/stores/images.store.ts) | Preserve the generated fields. Preserve the difference between an absent value, a reset and an explicit zero. |
| Exercise a failure or a response | [Store tests](../../packages/legacy/web/test/images.store.test.ts) and [fixtures](../../packages/legacy/web/test/fixtures) | Inject a Connect router into the test session. Browser, desktop and editor startup require a real client. |

Follow the [account store](../../packages/legacy/web/app/stores/account.store.ts) for new code. Store original messages and use generated request initializers for forms. Existing [MessageFields](../../packages/legacy/web/modules/rpc/runtime/fields.ts) projections are migration work. [Legacy command generation](../../packages/legacy/web/scripts/protoc-gen-commands.mjs) preserves positional calls already used by the session. New procedures use generated object requests. Existing adapters that transform streams, oneofs or editor fields remain visible in the dependency tree.

## Find the owner

| Change | Start here |
| --- | --- |
| Shared panel, control or interaction | [UI kit](modules/ui/ARCHITECTURE.md) |
| Artifact catalog, previews and access | [Artifacts](app/components/artifacts/ARCHITECTURE.md) |
| Browser navigation and tabs | [Browser](app/components/browser/ARCHITECTURE.md) |
| Session details and destinations | [Details](app/components/details/ARCHITECTURE.md) |
| File tabs and previews | [Files](app/components/files/ARCHITECTURE.md) |
| Simulator input and frames | [Simulator](app/components/simulator/ARCHITECTURE.md) |
| Side chat selection and streams | [Side chat](app/components/sideChat/ARCHITECTURE.md) |
| Terminal replay and rendering | [Terminal](app/components/terminal/ARCHITECTURE.md) |
| Task and agent counts, plan progress | [Panel activity](app/components/pane/ARCHITECTURE.md) |
| Grouped requests, paging and live updates | [Inbox](app/components/inbox/ARCHITECTURE.md) |
| History, scrolling and chapter jumps | [Transcript](app/components/transcript/ARCHITECTURE.md) |
| Commands, controls and streamed output | [Transcript tools](app/components/transcript/tool/ARCHITECTURE.md) |
| Device approvals, site access and questions | [Transcript requests](app/components/transcript/request/ARCHITECTURE.md) |
| Host registration, runner limits and group visibility | [Machines](app/components/settings/hosts/ARCHITECTURE.md) |
| Sidebar grouping, badges or pins | [Application sidebar](app/components/app/ARCHITECTURE.md) |
| Wire conversion for modes, status, background tools and limits | [Session protocol](app/lib/session/protocol/ARCHITECTURE.md) |
| Environment variables, working folders and branch choices | [Environment](app/components/environment/ARCHITECTURE.md) |
| New session, model policy or group menu | [Sessions](app/components/session/ARCHITECTURE.md) |
| Drafts, files and model favorites | [Composer](app/components/composer/ARCHITECTURE.md) |
| Change review and threads | [Diff](app/components/diff/ARCHITECTURE.md) |
| Source browsing, file imports and document edits | [Knowledge](app/components/knowledge/ARCHITECTURE.md) |
| Scheduled tasks, machine choices and run history | [Scheduled tasks](app/components/scheduled/ARCHITECTURE.md) |
| Board selection and folder bindings | [Issues](app/components/issues/ARCHITECTURE.md) |
| Skill, plugin or connector inspection | [Extensions](app/components/extensions/ARCHITECTURE.md) |
| LDAP, SSO and provisioning | [Identity](app/components/settings/identity/ARCHITECTURE.md) |
| Editable rules and effective policy | [Managed policy](app/components/settings/policy/ARCHITECTURE.md) |
| Preference patches and agent limits | [Session settings](app/components/settings/sessions/ARCHITECTURE.md) |
| Audit filters and pagination | [Audit](app/components/settings/audit/ARCHITECTURE.md) |
| Theme and size choices | [Appearance](app/components/settings/appearance/ARCHITECTURE.md) |
| Diagnostics and release checks | [About](app/components/settings/about/ARCHITECTURE.md) |
| Device permissions and profiles | [Computer](app/components/settings/computer/ARCHITECTURE.md) |
| Speech providers and voices | [Speech](app/components/settings/speech/ARCHITECTURE.md) |
| Settings access and drafts | [Settings](app/components/settings/ARCHITECTURE.md) |
| Provider credentials, model defaults and estimates | [Provider cards](app/components/settings/models/ARCHITECTURE.md) |
| Connection editing, previews or user administration | [Connections](app/components/settings/connections/ARCHITECTURE.md), [imports](app/components/settings/import/ARCHITECTURE.md), [users](app/components/settings/users/ARCHITECTURE.md) |
| Profile switching and authentication | [Account](app/components/account/ARCHITECTURE.md), [desktop](app/components/desktop/ARCHITECTURE.md), [web](app/components/web/ARCHITECTURE.md) |
| Local host directory and tunnel lifetime | [SSH hosts](app/components/ssh/ARCHITECTURE.md) |
| Connection changes, replay and stream cleanup | [Domain stores](app/stores/ARCHITECTURE.md) |
| Native shell, browser requests and editor integration | [Platform](modules/platform/ARCHITECTURE.md) |

## Choose the lifetime before adding state

A form owns its editable draft. A composable owns resources tied to a mounted feature. A store owns shared snapshots that survive navigation. A platform adapter owns host-specific I/O. For a delayed response, identify everything that can change while it is in flight. A card ID can survive a server switch, and a folder can be edited and changed back. Test both stale success and stale failure.

[Nuxt](../../packages/legacy/web/nuxt.config.ts) discovers composables one directory below `app/composables`. Keep pure calculations and domain logic under `app/lib`. Follow the [package rules](../../packages/legacy/web/AGENTS.md) and the [kit rules](../../packages/legacy/web/modules/ui/AGENTS.md). When moving an operation, update the owning module's guide and its test links. Unresolved behavior belongs in the [review list](inactive-actions.md).

## Refresh the dependency tree

Run these commands from `packages/legacy/web` after adding a page, changing a component name or moving imports. Nuxt supplies the component and auto-import registries. The generator updates the appendix, the embedded graph data in the HTML explorer and the SVG. Review the hand-written communication paths in [interactions.mjs](../../packages/legacy/web/scripts/architecture/interactions.mjs) when an operation or event changes. The matrices and file counts come from the source graph. Keep hand-written explanations above it.

```sh
pnpm exec nuxt prepare
node --test scripts/architecture/check.test.mjs
node scripts/architecture/generate.mjs
node scripts/architecture/generate.mjs --check
```

<!-- Generated dependency tree -->

## Full dependency tree

**889 source files · 4324 internal edges · 596 edges to packages and assets.**

Paths start at `packages/legacy/web`. Expand a branch to follow its dependencies. Every source expands once, on its first shortest path from a root. A ↪ marks another edge to a source already expanded elsewhere, including cycles. A ◆ ends at an external import or asset. The count in parentheses is the number of source files that reference that target.

| Edge | Meaning |
| --- | --- |
| entry | Nuxt startup, file-based routing, client plugins or globally registered Prose components |
| config | Module or stylesheet named in Nuxt configuration |
| view | Local component resolved in a Vue template |
| auto | Local symbol supplied by the Nuxt auto-import registry |
| import | Explicit static import or re-export, including mixed value and type declarations |
| type | Type-only declaration or import type |
| lazy | Dynamic import with a literal path |

The inventory covers Vue and TypeScript in `app` and `modules`, generated contracts and `nuxt.config.ts`. It excludes stories, tests, build tooling, dependencies inside third-party packages and implicit framework globals. A source edge shows possible use. It cannot predict which branch a server enables, which event arrives or which component a runtime string selects.

### Most referenced local files

| Source | Direct consumers |
| --- | ---: |
| [modules/locales/runtime.ts](../../packages/legacy/web/modules/locales/runtime.ts) | 354 |
| [app/lib/session/types.ts](../../packages/legacy/web/app/lib/session/types.ts) | 155 |
| [modules/ui/components/element/button/Button.vue](../../packages/legacy/web/modules/ui/components/element/button/Button.vue) | 140 |
| [modules/ui/components/element/icon/Icon.vue](../../packages/legacy/web/modules/ui/components/element/icon/Icon.vue) | 134 |
| [app/stores/session.store.ts](../../packages/legacy/web/app/stores/session.store.ts) | 95 |
| [app/lib/error.ts](../../packages/legacy/web/app/lib/error.ts) | 83 |
| [app/stores/connection.store.ts](../../packages/legacy/web/app/stores/connection.store.ts) | 75 |
| [modules/ui/components/feedback/notice/Notice.vue](../../packages/legacy/web/modules/ui/components/feedback/notice/Notice.vue) | 69 |
| [app/gen/harness/agent/v1/agent_pb.ts](../../packages/legacy/web/app/gen/harness/agent/v1/agent_pb.ts) | 64 |
| [modules/ui/components/element/icon-button/IconButton.vue](../../packages/legacy/web/modules/ui/components/element/icon-button/IconButton.vue) | 63 |
| [modules/ui/components/form/input/Input.vue](../../packages/legacy/web/modules/ui/components/form/input/Input.vue) | 62 |
| [app/composables/forms/useFormSubmission.ts](../../packages/legacy/web/app/composables/forms/useFormSubmission.ts) | 40 |
| [app/lib/providers/types.ts](../../packages/legacy/web/app/lib/providers/types.ts) | 37 |
| [modules/platform/desktop.ts](../../packages/legacy/web/modules/platform/desktop.ts) | 35 |
| [modules/ui/components/form/select/Select.vue](../../packages/legacy/web/modules/ui/components/form/select/Select.vue) | 35 |

### Entry points and descendants

A ↓ continues in a separate section named after the file. Branch sizes count the edges shown in each section.

<details>
<summary>nuxt.config.ts · 51 edges</summary>

```text
nuxt.config.ts
├─ ◆ @nuxt/eslint (1) · config
├─ ◆ @nuxt/ui (3) · config
├─ ◆ @nuxtjs/mdc (2) · config
├─ app/app.config.ts (1) · entry
├─ app/app.vue (1) · entry ↓
├─ ◆ app/assets/css/main.css (1) · config
├─ app/components/prose/ProseA.vue (2) · entry ↓
├─ app/components/prose/ProseBlockquote.vue (1) · entry
├─ app/components/prose/ProseChatLink.vue (1) · entry ↓
├─ app/components/prose/ProseCode.vue (1) · entry
├─ app/components/prose/ProseEm.vue (1) · entry
├─ app/components/prose/ProseH1.vue (1) · entry
├─ app/components/prose/ProseH2.vue (1) · entry
├─ app/components/prose/ProseH3.vue (1) · entry
├─ app/components/prose/ProseH4.vue (1) · entry
├─ app/components/prose/ProseHr.vue (1) · entry
├─ app/components/prose/ProseImg.vue (1) · entry ↓
├─ app/components/prose/ProseLi.vue (1) · entry
├─ app/components/prose/ProseOl.vue (1) · entry
├─ app/components/prose/ProseP.vue (1) · entry
├─ app/components/prose/ProsePre.vue (1) · entry ↓
├─ app/components/prose/ProseStrong.vue (1) · entry
├─ app/components/prose/ProseTable.vue (1) · entry
├─ app/components/prose/ProseTbody.vue (1) · entry
├─ app/components/prose/ProseTd.vue (1) · entry
├─ app/components/prose/ProseTh.vue (1) · entry
├─ app/components/prose/ProseThead.vue (1) · entry
├─ app/components/prose/ProseTr.vue (1) · entry
├─ app/components/prose/ProseUl.vue (1) · entry
├─ app/pages/artifacts.vue (1) · entry ↓
├─ app/pages/attempts.vue (1) · entry ↓
├─ app/pages/extensions.vue (1) · entry ↓
├─ app/pages/inbox.vue (1) · entry ↓
├─ app/pages/index.vue (1) · entry ↓
├─ app/pages/issues.vue (1) · entry ↓
├─ app/pages/knowledge.vue (1) · entry ↓
├─ app/pages/scheduled.vue (1) · entry ↓
├─ app/pages/settings.vue (1) · entry
├─ app/plugins/appearance.client.ts (1) · entry
│  └─ ↪ app/composables/settings/useAppearance.ts (17) · auto
├─ app/plugins/no-text-suggestions.client.ts (1) · entry
├─ app/themes/index.ts (16) · import ↓
├─ ◆ katex/dist/katex.min.css (1) · config
├─ modules/locales/index.ts (1) · config
│  └─ ◆ nuxt/kit (3) · import
├─ modules/stores/index.ts (1) · config
│  └─ ◆ nuxt/kit (3) · import
├─ modules/ui/index.ts (1) · config
│  └─ ◆ nuxt/kit (3) · import
├─ ◆ package.json (1) · import
└─ ◆ temml/dist/Temml-Local.css (1) · config
```

</details>

<details>
<summary>app/app.vue · 59 edges</summary>

```text
app/app.vue
├─ app/components/app/Reconnect.vue (1) · view ↓
├─ app/components/app/Recovery.vue (1) · view ↓
├─ app/components/app/Regions.vue (1) · view
│  ├─ ↪ app/composables/accessibility/useScreenReader.ts (3) · auto
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ app/components/desktop/SignIn.vue (1) · view ↓
├─ app/components/search/Modal.vue (1) · view ↓
├─ app/components/settings/Modal.vue (1) · view ↓
├─ app/components/ssh/HostBar.vue (1) · view ↓
├─ app/components/web/Console.vue (1) · view ↓
├─ app/composables/accessibility/useScreenReader.ts (3) · auto
│  ├─ app/lib/a11y/announce.ts (1) · import
│  │  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  └─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ↪ app/stores/session.store.ts (95) · auto
├─ app/composables/notifications/useTurnNotifications.ts (1) · auto ↓
├─ app/composables/notifications/useUserNotifications.ts (1) · auto
│  ├─ app/lib/session/shown.ts (3) · import
│  ├─ app/lib/session/userTools.ts (6) · import
│  │  ├─ ↪ app/lib/session/shown.ts (3) · import
│  │  └─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ modules/platform/identity.ts (6) · import
├─ app/composables/platform/useDesktopStartup.ts (1) · import ↓
├─ app/composables/platform/useIdeHost.ts (1) · auto
│  ├─ ↪ app/composables/settings/useAppearance.ts (17) · auto
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  └─ ↪ modules/platform/ide.ts (5) · import
├─ app/composables/settings/useDeviceSettings.ts (1) · auto
│  ├─ ↪ app/composables/settings/useAppearance.ts (17) · auto
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/themes/index.ts (16) · type
│  └─ ◆ vue (240) · import
├─ app/lib/sound.ts (4) · import
├─ app/stores/branding.store.ts (4) · auto ↓
├─ app/stores/session.store.ts (95) · auto ↓
├─ app/stores/ssh.store.ts (10) · auto
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ app/gen/harness/agent/v1/ssh_hosts_pb.ts (6) · type
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/lib/ssh/index.ts (7) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ modules/locales/runtime.ts (354) · auto
│  ├─ ◆ app/i18n/locales/ru.json (1) · import
│  └─ ◆ app/i18n/locales/zh-Hans.json (1) · import
├─ modules/platform/endpoint.ts (4) · import
│  └─ modules/rpc/runtime/token.ts (2) · import
├─ modules/platform/ide.ts (5) · import
└─ modules/ui/components/feedback/loader/Loader.vue (17) · view
   ├─ ↪ modules/locales/runtime.ts (354) · auto
   ├─ modules/ui/components/brand/mark/Mark.vue (6) · view
   └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/app/Reconnect.vue · 29 edges</summary>

```text
app/components/app/Reconnect.vue
├─ app/components/app/Mascot.vue (3) · view
│  ├─ ◆ app/assets/mascot-cat-animated.svg (1) · import
│  └─ ◆ app/assets/mascot-cat-repair.svg (1) · import
├─ app/composables/account/useAccountSession.ts (5) · import
│  ├─ app/lib/account/recent.ts (2) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ app/stores/account.store.ts (8) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  ├─ app/gen/harness/apps/v1/apps_pb.ts (4) · import
│  │  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  ├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  ├─ ↪ app/lib/sharedRead.ts (9) · import
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ◆ pinia (54) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/stores/branding.store.ts (4) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  ├─ ↪ modules/platform/endpoint.ts (4) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/stores/connection.store.ts (75) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/app/Recovery.vue · 15 edges</summary>

```text
app/components/app/Recovery.vue
├─ app/stores/recovery.store.ts (8) · import
│  ├─ ◆ @connectrpc/connect (30) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/streams.ts (3) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ↪ modules/ui/types.ts (28) · type
└─ modules/ui/components/overlay/modal/Modal.vue (23) · view
   └─ ◆ reka-ui (5) · import
```

</details>

<details>
<summary>app/components/desktop/SignIn.vue · 34 edges</summary>

```text
app/components/desktop/SignIn.vue
├─ app/components/desktop/UpgradeRequired.vue (1) · import
│  ├─ app/composables/platform/useDesktopUpgrade.ts (1) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/composables/platform/useAppUpdate.ts (4) · import
│  │  ├─ ↪ app/lib/releases.ts (3) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  └─ ↪ modules/platform/desktop.ts (35) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/platform/desktop.ts (35) · type
│  ├─ ↪ modules/ui/components/brand/wordmark/Wordmark.vue (6) · view
│  └─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ app/composables/account/useDesktopSignIn.ts (1) · import
│  ├─ ↪ app/composables/settings/useAppearance.ts (17) · import
│  ├─ ↪ app/lib/account/recent.ts (2) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ app/themes/page.ts (3) · import
│  │  └─ ↪ app/themes/index.ts (16) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ modules/platform/components/AppExternalLink.vue (21) · view
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ modules/platform/desktop.ts (35) · type
│  ├─ ◆ @tauri-apps/api/core (1) · lazy
│  ├─ ◆ @tauri-apps/api/event (1) · lazy
│  ├─ ◆ @tauri-apps/plugin-dialog (1) · lazy
│  ├─ ◆ @tauri-apps/plugin-notification (1) · lazy
│  ├─ ◆ @tauri-apps/plugin-opener (1) · lazy
│  ├─ app/lib/deeplink.ts (3) · type
│  ├─ ↪ app/lib/sound.ts (4) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ modules/ui/components/brand/wordmark/Wordmark.vue (6) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/search/Modal.vue · 45 edges</summary>

```text
app/components/search/Modal.vue
├─ app/composables/navigation/useSearchPalette.ts (1) · import
│  ├─ ↪ app/composables/navigation/useArtifactOpen.ts (5) · auto
│  ├─ ↪ app/composables/navigation/useSearch.ts (3) · auto
│  ├─ app/composables/navigation/useSearchResults.ts (1) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/search.ts (3) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ app/stores/search.store.ts (1) · import
│  │  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  │  │  ├─ ↪ app/lib/library/types.ts (24) · import
│  │  │  ├─ ↪ app/stores/library.store.ts (10) · import
│  │  │  ├─ ↪ app/stores/session.store.ts (95) · import
│  │  │  └─ ◆ pinia (54) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/panes/useShow.ts (10) · auto
│  ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
│  ├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
│  ├─ ↪ app/lib/library/types.ts (24) · import
│  ├─ ↪ app/lib/search.ts (3) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  ├─ ↪ modules/ui/utils/navigation.ts (5) · import
│  └─ ◆ vue (240) · import
├─ app/lib/search.ts (3) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ modules/ui/components/feedback/empty/Empty.vue (18) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/utils/icons.ts (30) · type
├─ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  └─ ◆ vue (240) · import
├─ modules/ui/components/navigation/keys/Keys.vue (8) · view
├─ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/types.ts (28) · type
│  └─ ◆ vue (240) · import
├─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ modules/ui/utils/navigation.ts (5) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/settings/Modal.vue · 9 edges</summary>

```text
app/components/settings/Modal.vue
├─ app/components/settings/Page.vue (2) · view ↓
├─ app/composables/settings/useSettingsModal.ts (8) · auto
│  ├─ app/lib/settings.ts (2) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ↪ modules/ui/utils/icons.ts (30) · type
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
└─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
```

</details>

<details>
<summary>app/components/settings/Page.vue · 40 edges</summary>

```text
app/components/settings/Page.vue
├─ app/components/settings/Styles.vue (1) · view ↓
├─ app/components/settings/about/Frame.vue (1) · view ↓
├─ app/components/settings/account/Profile.vue (1) · view ↓
├─ app/components/settings/account/Usage.vue (1) · view ↓
├─ app/components/settings/appearance/Frame.vue (1) · view ↓
├─ app/components/settings/apps/Frame.vue (1) · view ↓
├─ app/components/settings/audit/Frame.vue (1) · view ↓
├─ app/components/settings/cloud/Frame.vue (1) · view ↓
├─ app/components/settings/computer/Frame.vue (1) · view ↓
├─ app/components/settings/connections/Catalog.vue (1) · view ↓
├─ app/components/settings/connections/CodeHosts.vue (1) · view ↓
├─ app/components/settings/hosts/Ssh.vue (1) · view ↓
├─ app/components/settings/identity/Ldap.vue (1) · view ↓
├─ app/components/settings/identity/Provisioning.vue (1) · view ↓
├─ app/components/settings/identity/Sso.vue (1) · view ↓
├─ app/components/settings/import/Frame.vue (1) · view ↓
├─ app/components/settings/models/Images.vue (1) · view ↓
├─ app/components/settings/models/Providers.vue (1) · view ↓
├─ app/components/settings/policy/Frame.vue (1) · view ↓
├─ app/components/settings/search/Frame.vue (1) · view ↓
├─ app/components/settings/sessions/Frame.vue (1) · view ↓
├─ app/components/settings/sessions/Hooks.vue (1) · view ↓
├─ app/components/settings/sessions/Memory.vue (1) · view ↓
├─ app/components/settings/sessions/Sandbox.vue (1) · view ↓
├─ app/components/settings/speech/Frame.vue (1) · view ↓
├─ app/components/settings/users/Frame.vue (1) · view ↓
├─ app/components/settings/users/Roles.vue (1) · view ↓
├─ app/composables/settings/useSettingsNavigation.ts (1) · import
│  ├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ ↪ app/lib/settings.ts (2) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · auto
│  ├─ ↪ app/stores/preferences.store.ts (6) · auto
│  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  ├─ ↪ modules/ui/types.ts (28) · type
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
└─ ↪ modules/ui/components/form/select/Select.vue (35) · view
```

</details>

<details>
<summary>app/components/settings/Styles.vue · 35 edges</summary>

```text
app/components/settings/Styles.vue
├─ ◆ @bufbuild/protobuf (115) · import
├─ app/components/settings/AddDialog.vue (20) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/settings/Scope.vue (6) · view
│  ├─ ↪ app/gen/harness/common/v1/scope_pb.ts (8) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
│  └─ ◆ vue (240) · import
├─ ↪ app/components/settings/provider/Remove.vue (22) · view
├─ app/components/settings/provider/Tile.vue (7) · view
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ app/composables/settings/useSettingsRead.ts (9) · import
├─ ↪ app/composables/users/useAccess.ts (10) · auto
├─ ↪ app/gen/harness/common/v1/scope_pb.ts (8) · import
├─ ↪ app/gen/harness/sync/v1/sync_pb.ts (2) · import
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/stores/styles.store.ts (8) · auto+import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
├─ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (9) · view
└─ ↪ modules/ui/utils/icons.ts (30) · type
```

</details>

<details>
<summary>app/components/settings/about/Frame.vue · 38 edges</summary>

```text
app/components/settings/about/Frame.vue
├─ ↪ app/components/app/Brand.vue (4) · view
├─ ↪ app/components/app/Build.vue (3) · view
├─ ↪ app/components/app/Mascot.vue (3) · view
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ app/components/settings/about/Doctor.vue (1) · view
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ app/lib/doctor.ts (3) · type
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/device.store.ts (12) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ app/composables/settings/useAboutActions.ts (1) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/stores/device.store.ts (12) · auto
│  └─ ↪ modules/platform/desktop.ts (35) · import
├─ app/composables/settings/useAboutVersions.ts (1) · import
│  ├─ ↪ app/composables/account/useAccountSession.ts (5) · import
│  ├─ ↪ app/composables/platform/useAppUpdate.ts (4) · auto
│  ├─ ↪ app/lib/releases.ts (3) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  ├─ app/stores/users.store.ts (9) · auto
│  │  ├─ ↪ app/gen/harness/auth/v1/admin_pb.ts (8) · import
│  │  ├─ ↪ app/lib/operations.ts (18) · import
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  ├─ ↪ app/lib/users/types.ts (15) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  └─ ◆ pinia (54) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ modules/ui/components/brand/wordmark/Wordmark.vue (6) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/settings/account/Profile.vue · 62 edges</summary>

```text
app/components/settings/account/Profile.vue
├─ ↪ app/components/account/Reaction.vue (2) · view
├─ app/components/settings/account/Mfa.vue (1) · view
│  ├─ app/composables/account/useAccountMfa.ts (1) · import
│  │  ├─ ↪ app/composables/account/useAccountConnection.ts (3) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/gen/harness/auth/v1/mfa_pb.ts (3) · type
│  │  ├─ ↪ app/stores/enterprise.store.ts (11) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ app/components/settings/account/Password.vue (1) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/stores/account.store.ts (8) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
├─ app/composables/account/useAccountDevices.ts (1) · import
│  ├─ app/composables/account/useAccountConnection.ts (3) · import
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/settings/useActionConfirmation.ts (6) · import
│  ├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · type
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/account.store.ts (8) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ◆ vue (240) · import
├─ app/composables/account/useAccountProfile.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ↪ app/composables/account/useAccountConnection.ts (3) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import
│  ├─ ↪ app/lib/account/avatar.ts (3) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/account.store.ts (8) · import
│  ├─ app/utils/avatar.ts (1) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/account/useAccountSession.ts (5) · import
├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import
├─ ↪ app/lib/account/avatar.ts (3) · import
├─ app/lib/account/time.ts (4) · import
│  ├─ ↪ app/utils/format.ts (22) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ ↪ app/stores/account.store.ts (8) · auto
├─ ↪ app/stores/recovery.store.ts (8) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto+import
├─ ↪ modules/ui/components/data/group-chip/GroupChip.vue (2) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (9) · view
└─ modules/ui/utils/avatarColor.ts (3) · import
```

</details>

<details>
<summary>app/components/settings/account/Usage.vue · 36 edges</summary>

```text
app/components/settings/account/Usage.vue
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/account/UsageTable.vue (1) · view
│  ├─ ↪ app/lib/account/time.ts (4) · import
│  ├─ ↪ app/lib/usage/format.ts (3) · import
│  ├─ ↪ app/lib/usage/types.ts (8) · type
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ app/composables/account/useUsageChart.ts (1) · import
│  ├─ ↪ app/lib/usage/format.ts (3) · import
│  ├─ app/lib/usage/series.ts (1) · import
│  │  └─ ↪ app/lib/usage/types.ts (8) · type
│  ├─ ↪ app/lib/usage/types.ts (8) · type
│  └─ ◆ vue (240) · import
├─ app/composables/settings/useUsageReport.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/usage/types.ts (8) · type
│  ├─ ↪ app/stores/account.store.ts (8) · auto
│  ├─ ↪ app/stores/connection.store.ts (75) · auto
│  ├─ ↪ app/stores/enterprise.store.ts (11) · auto
│  ├─ app/stores/usage.store.ts (1) · auto
│  │  ├─ ↪ app/lib/operations.ts (18) · import
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  └─ ◆ pinia (54) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/platform/download.ts (6) · import
│  └─ ◆ vue (240) · import
├─ app/lib/usage/format.ts (3) · import
│  └─ ↪ app/lib/usage/types.ts (8) · type
├─ app/lib/usage/types.ts (8) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
└─ ↪ modules/ui/components/form/select/Select.vue (35) · view
```

</details>

<details>
<summary>app/components/settings/appearance/Frame.vue · 70 edges</summary>

```text
app/components/settings/appearance/Frame.vue
├─ ↪ app/components/settings/Scope.vue (6) · view
├─ app/components/settings/Themes.vue (2) · view
│  ├─ app/components/settings/appearance/Theme.vue (1) · view
│  │  └─ ↪ app/themes/index.ts (16) · type
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/composables/settings/useAppearance.ts (17) · import
│  ├─ ↪ app/gen/harness/auth/v1/directory_pb.ts (10) · type
│  ├─ ↪ app/themes/import.ts (4) · import
│  ├─ ↪ app/themes/index.ts (16) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
│  └─ ◆ vue (240) · import
├─ app/components/settings/appearance/Code.vue (1) · view
│  └─ ↪ app/themes/index.ts (16) · type
├─ app/components/settings/appearance/Transcript.vue (1) · view
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ app/composables/settings/useSettingsRead.ts (9) · import
│  ├─ ↪ app/gen/harness/common/v1/scope_pb.ts (8) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/styles.store.ts (8) · auto+import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  └─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (9) · view
├─ app/components/settings/server/Frame.vue (1) · view
│  ├─ ◆ @bufbuild/protobuf (115) · import
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ app/components/settings/Themes.vue (2) · view
│  ├─ app/components/settings/server/Preview.vue (1) · view
│  │  ├─ ↪ app/components/app/Brand.vue (4) · view
│  │  ├─ ↪ app/composables/settings/useAppearance.ts (17) · import
│  │  ├─ ↪ app/gen/harness/auth/v1/directory_pb.ts (10) · type
│  │  ├─ ↪ app/themes/import.ts (4) · import
│  │  ├─ ↪ app/themes/index.ts (16) · type
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/brand/mark/Mark.vue (6) · view
│  │  ├─ ↪ modules/ui/components/brand/wordmark/Wordmark.vue (6) · view
│  │  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  │  └─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
│  ├─ ↪ app/gen/harness/auth/v1/directory_pb.ts (10) · import
│  ├─ ↪ app/lib/serverLogo.ts (2) · import
│  ├─ ↪ app/stores/branding.store.ts (4) · auto
│  ├─ ↪ app/themes/import.ts (4) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ modules/ui/components/form/level-slider/LevelSlider.vue (2) · view
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/types.ts (28) · type
│  │  ├─ ↪ modules/ui/utils/levels.ts (3) · import
│  │  └─ ◆ vue (240) · import
│  └─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
├─ ↪ app/composables/accessibility/useScreenReader.ts (3) · auto
├─ app/composables/settings/useAppearanceSettings.ts (1) · import
│  ├─ ↪ app/composables/settings/useAppearance.ts (17) · import
│  ├─ ↪ app/themes/index.ts (16) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/users/useAccess.ts (10) · auto
├─ ↪ app/themes/index.ts (16) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (9) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
```

</details>

<details>
<summary>app/components/settings/apps/Frame.vue · 54 edges</summary>

```text
app/components/settings/apps/Frame.vue
├─ ◆ @bufbuild/protobuf (115) · import
├─ app/components/settings/AddButton.vue (10) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ app/components/settings/AddDialog.vue (20) · view
├─ app/components/settings/apps/Invite.vue (1) · view
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ app/components/settings/common/Access.vue (2) · view
│  ├─ app/components/settings/common/AccessPicker.vue (1) · view
│  │  ├─ ↪ app/components/settings/CheckSwitch.vue (4) · view
│  │  ├─ ↪ app/lib/settings/access.ts (2) · type
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  │  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  │  └─ ◆ vue (240) · import
│  ├─ app/lib/settings/access.ts (2) · type
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ app/components/settings/provider/Entry.vue (11) · view
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/settings/provider/Filter.vue (5) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  └─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ app/components/settings/provider/Tile.vue (7) · view
├─ ↪ app/gen/harness/apps/v1/apps_pb.ts (4) · import
├─ app/lib/settings/telegram.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · import
│  ├─ ↪ app/gen/harness/apps/v1/apps_pb.ts (4) · type
│  ├─ app/gen/harness/common/v1/errors_pb.ts (3) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/lib/error.ts (83) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ app/stores/chatApps.store.ts (1) · auto
│  ├─ ↪ app/gen/harness/apps/v1/apps_pb.ts (4) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  ├─ ↪ app/lib/users/types.ts (15) · type
│  ├─ ↪ app/stores/users.store.ts (9) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
├─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
└─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
```

</details>

<details>
<summary>app/components/settings/audit/Frame.vue · 50 edges</summary>

```text
app/components/settings/audit/Frame.vue
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/audit/Decisions.vue (1) · view
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ app/composables/settings/useAuditLog.ts (3) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ app/components/settings/audit/Mcp.vue (1) · view
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ app/composables/settings/useAuditLog.ts (3) · import
│  ├─ ↪ app/lib/mcp/types.ts (9) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  └─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ app/composables/settings/useAuditLog.ts (3) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/enterprise.store.ts (11) · import
│  ├─ ↪ modules/platform/download.ts (6) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ app/lib/enterprise/activity.ts (1) · import
│  └─ ↪ app/lib/enterprise/types.ts (21) · type
├─ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/gen/harness/auth/v1/directory_pb.ts (10) · type
│  ├─ app/gen/harness/auth/v1/managed_policy_pb.ts (2) · type
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ app/gen/harness/auth/v1/roles_pb.ts (3) · type
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ app/gen/harness/auth/v1/sso_pb.ts (3) · type
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  └─ ↪ app/gen/harness/auth/v1/admin_pb.ts (8) · import+type
│  ├─ ↪ app/lib/users/types.ts (15) · type
│  ├─ ↪ modules/platform/download.ts (6) · import
│  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/settings/cloud/Frame.vue · 70 edges</summary>

```text
app/components/settings/cloud/Frame.vue
├─ app/components/settings/cloud/Hosts.vue (1) · view
│  ├─ ◆ @bufbuild/protobuf (115) · import
│  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  ├─ app/components/settings/cloud/Limits.vue (2) · view
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  └─ modules/ui/components/form/slider/Slider.vue (1) · view
│  │     └─ ◆ vue (240) · import
│  ├─ ↪ app/gen/harness/cloud/v1/cloud_pb.ts (10) · import
│  ├─ ↪ app/stores/cloud.store.ts (4) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
│  ├─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
│  └─ ◆ vue (240) · import
├─ app/components/settings/cloud/Machines.vue (1) · view
│  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  ├─ ↪ app/components/settings/cloud/Limits.vue (2) · view
│  ├─ app/components/settings/cloud/Software.vue (1) · view
│  │  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  │  ├─ ↪ app/components/settings/CheckSwitch.vue (4) · view
│  │  ├─ ↪ app/gen/harness/cloud/v1/cloud_pb.ts (10) · type
│  │  ├─ ↪ app/lib/cloud/software.ts (2) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  │  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  │  └─ ◆ vue (240) · import
│  ├─ app/components/settings/cloud/Usage.vue (1) · view
│  │  ├─ ↪ app/gen/harness/cloud/v1/cloud_pb.ts (10) · type
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/components/settings/common/Access.vue (2) · view
│  ├─ app/composables/settings/useCloudMachines.ts (1) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · import
│  │  ├─ ↪ app/gen/harness/cloud/v1/cloud_pb.ts (10) · import
│  │  ├─ ↪ app/stores/cloud.store.ts (4) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/gen/harness/cloud/v1/cloud_pb.ts (10) · import
│  ├─ app/lib/cloud/software.ts (2) · import
│  │  ├─ ◆ app/assets/software/bash.svg (1) · import
│  │  ├─ ◆ app/assets/software/cplusplus.svg (1) · import
│  │  ├─ ◆ app/assets/software/docker.svg (1) · import
│  │  ├─ ◆ app/assets/software/dotnetcore.svg (1) · import
│  │  ├─ ◆ app/assets/software/go.svg (1) · import
│  │  ├─ ◆ app/assets/software/java.svg (1) · import
│  │  ├─ ◆ app/assets/software/php.svg (1) · import
│  │  ├─ ◆ app/assets/software/postgresql.svg (1) · import
│  │  ├─ ◆ app/assets/software/python.svg (1) · import
│  │  ├─ ◆ app/assets/software/ruby.svg (1) · import
│  │  ├─ ◆ app/assets/software/rust.svg (1) · import
│  │  ├─ ◆ app/assets/software/typescript.svg (1) · import
│  │  ├─ ↪ app/gen/harness/cloud/v1/cloud_pb.ts (10) · type
│  │  └─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
├─ ↪ app/stores/cloud.store.ts (4) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/settings/computer/Frame.vue · 32 edges</summary>

```text
app/components/settings/computer/Frame.vue
├─ app/components/settings/computer/Chrome.vue (1) · view
│  ├─ app/composables/settings/useChromeSettings.ts (1) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  │  ├─ ↪ app/composables/settings/useSettingsRead.ts (9) · import
│  │  ├─ ↪ app/stores/browser.store.ts (7) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
├─ app/components/settings/computer/Profile.vue (1) · view
│  ├─ app/composables/settings/useComputerSettings.ts (1) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/device.store.ts (12) · auto
│  │  ├─ ↪ modules/platform/desktop.ts (35) · import
│  │  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/session/computer.ts (6) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
│  ├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (9) · view
│  ├─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
│  └─ ↪ modules/ui/types.ts (28) · type
└─ ↪ app/stores/connection.store.ts (75) · import
```

</details>

<details>
<summary>app/components/settings/connections/Catalog.vue · 73 edges</summary>

```text
app/components/settings/connections/Catalog.vue
├─ ↪ app/components/settings/AddButton.vue (10) · view
├─ ↪ app/components/settings/AddDialog.vue (20) · view
├─ app/components/settings/connections/Form.vue (1) · view
│  ├─ app/components/settings/connections/SignIn.vue (1) · view
│  │  ├─ ↪ app/lib/issues/types.ts (27) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  │  └─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ app/composables/review/useVcsChoices.ts (1) · auto
│  │  ├─ ↪ app/lib/issues/types.ts (27) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/vcs.store.ts (6) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ app/composables/settings/useConnectionForm.ts (1) · import
│  │  ├─ ↪ app/composables/connections/useConnectionActions.ts (7) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/lib/issues/types.ts (27) · import
│  │  ├─ ↪ app/stores/trackers.store.ts (6) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  └─ ↪ modules/ui/types.ts (28) · type
├─ app/components/settings/connections/Group.vue (2) · view
├─ app/components/settings/connections/Row.vue (1) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  └─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ app/components/settings/provider/Entry.vue (11) · view
├─ app/composables/settings/useConnectionAuthorization.ts (3) · import
│  ├─ ↪ app/composables/connections/useConnectionActions.ts (7) · import
│  ├─ ↪ app/gen/harness/vcs/v1/vcs_pb.ts (7) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · type
│  ├─ ↪ app/lib/poll.ts (3) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/trackers.store.ts (6) · import
│  ├─ app/stores/vcs.store.ts (6) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  │  ├─ ↪ app/gen/harness/vcs/v1/vcs_pb.ts (7) · import
│  │  ├─ ↪ app/lib/operations.ts (18) · import
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  │  ├─ ◆ pinia (54) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  ├─ modules/platform/github.ts (1) · import
│  │  └─ ↪ app/gen/harness/vcs/v1/vcs_pb.ts (7) · type
│  └─ ◆ vue (240) · import
├─ app/composables/settings/useConnectionCatalog.ts (1) · import
│  ├─ app/composables/settings/useConnectionDirectory.ts (3) · import
│  │  ├─ ↪ app/composables/connections/useConnectionActions.ts (7) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ app/stores/trackers.store.ts (6) · auto
│  ├─ ↪ app/stores/users.store.ts (9) · auto
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/issues/types.ts (27) · import
├─ ↪ app/stores/trackers.store.ts (6) · auto
├─ app/utils/providerLogos.ts (1) · import
│  └─ ↪ modules/ui/utils/providerLogos.ts (3) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/settings/connections/CodeHosts.vue · 45 edges</summary>

```text
app/components/settings/connections/CodeHosts.vue
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/connections/GitLab.vue (1) · view
│  ├─ ↪ app/gen/harness/vcs/v1/vcs_pb.ts (7) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ ↪ app/components/settings/connections/Group.vue (2) · view
├─ app/components/settings/provider/Form.vue (6) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ app/components/settings/provider/Preset.vue (1) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  └─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ app/components/settings/provider/Remove.vue (22) · view
├─ app/composables/settings/useCodeHosts.ts (1) · import
│  ├─ app/composables/settings/useCodeHostForms.ts (1) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · import
│  │  ├─ ↪ app/composables/settings/useConnectionAuthorization.ts (3) · type
│  │  ├─ ↪ app/composables/settings/useConnectionDirectory.ts (3) · type
│  │  ├─ ↪ app/gen/harness/vcs/v1/vcs_pb.ts (7) · import
│  │  ├─ ↪ app/stores/vcs.store.ts (6) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/settings/useConnectionAuthorization.ts (3) · import
│  ├─ ↪ app/composables/settings/useConnectionDirectory.ts (3) · import
│  ├─ ↪ app/gen/harness/agent/v1/pr_create_pb.ts (3) · type
│  ├─ ↪ app/gen/harness/vcs/v1/vcs_pb.ts (7) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/users.store.ts (9) · auto
│  ├─ ↪ app/stores/vcs.store.ts (6) · auto
│  └─ ◆ vue (240) · import
├─ app/gen/harness/vcs/v1/vcs_pb.ts (7) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import+type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/settings/hosts/Ssh.vue · 14 edges</summary>

```text
app/components/settings/hosts/Ssh.vue
├─ ◆ @bufbuild/protobuf (115) · import
├─ ↪ app/components/settings/AddButton.vue (10) · view
├─ ↪ app/components/settings/AddDialog.vue (20) · view
├─ ↪ app/components/settings/provider/Remove.vue (22) · view
├─ ↪ app/components/ssh/ConnectModal.vue (3) · view
├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
├─ ↪ app/gen/harness/agent/v1/ssh_hosts_pb.ts (6) · import
├─ ↪ app/stores/ssh.store.ts (10) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/settings/identity/Ldap.vue · 33 edges</summary>

```text
app/components/settings/identity/Ldap.vue
├─ app/components/settings/identity/LdapFields.vue (1) · view
│  ├─ app/components/settings/identity/Attributes.vue (2) · view
│  │  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  └─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ ↪ app/components/settings/identity/Mappings.vue (3) · view
│  ├─ ↪ app/composables/settings/useLdapForm.ts (2) · type
│  ├─ ↪ app/lib/users/types.ts (15) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  ├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
├─ app/composables/settings/useLdapForm.ts (2) · import
│  ├─ app/composables/settings/useIdentitySettings.ts (4) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  │  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  │  ├─ ↪ app/composables/users/useRoles.ts (5) · auto
│  │  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/users/types.ts (15) · import
│  ├─ ↪ app/stores/users.store.ts (9) · auto
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/settings/identity/Provisioning.vue · 29 edges</summary>

```text
app/components/settings/identity/Provisioning.vue
├─ ↪ app/components/settings/AddButton.vue (10) · view
├─ ↪ app/components/settings/AddDialog.vue (20) · view
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/Secret.vue (2) · view
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ app/components/settings/identity/Mappings.vue (3) · view
│  ├─ ↪ app/composables/users/useRoles.ts (5) · auto
│  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/lib/users/types.ts (15) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ ↪ app/composables/platform/useCopyText.ts (20) · import
├─ app/composables/settings/useScimForm.ts (1) · import
│  ├─ ↪ app/composables/settings/useActionConfirmation.ts (6) · import
│  ├─ ↪ app/composables/settings/useIdentitySettings.ts (4) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/stores/enterprise.store.ts (11) · auto
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/settings/identity/Sso.vue · 37 edges</summary>

```text
app/components/settings/identity/Sso.vue
├─ ↪ app/components/settings/AddButton.vue (10) · view
├─ ↪ app/components/settings/AddDialog.vue (20) · view
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/identity/ProviderFields.vue (1) · view
│  ├─ ↪ app/components/settings/identity/Attributes.vue (2) · view
│  ├─ ↪ app/components/settings/identity/Mappings.vue (3) · view
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ app/composables/settings/useSsoProviderForm.ts (2) · type
│  │  ├─ ↪ app/composables/settings/useActionConfirmation.ts (6) · import
│  │  ├─ ↪ app/composables/settings/useIdentitySettings.ts (4) · import
│  │  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  │  ├─ ↪ app/stores/enterprise.store.ts (11) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ ↪ app/components/settings/provider/Entry.vue (11) · view
├─ ↪ app/components/settings/provider/Tile.vue (7) · view
├─ app/composables/settings/useSsoSettings.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/settings/useIdentitySettings.ts (4) · import
│  ├─ ↪ app/composables/settings/useSsoProviderForm.ts (2) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ app/lib/users/types.ts (15) · type
│  ├─ ↪ app/stores/enterprise.store.ts (11) · auto
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/enterprise/types.ts (21) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
```

</details>

<details>
<summary>app/components/settings/import/Frame.vue · 81 edges</summary>

```text
app/components/settings/import/Frame.vue
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/import/Claude.vue (1) · view
│  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  ├─ app/components/settings/CheckSwitch.vue (4) · view
│  │  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ app/components/settings/import/Actions.vue (2) · view
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  │  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
│  ├─ app/components/settings/import/Run.vue (2) · view
│  │  ├─ ↪ app/lib/import/types.ts (9) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  └─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ app/components/settings/import/Selection.vue (2) · view
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  └─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ app/composables/forms/useImportForm.ts (2) · import
│  │  ├─ app/composables/forms/useImportRun.ts (1) · import
│  │  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  │  ├─ ↪ app/lib/import/types.ts (9) · import
│  │  │  └─ ◆ vue (240) · import
│  │  ├─ ↪ app/composables/forms/useImportScan.ts (3) · import
│  │  ├─ ↪ app/lib/import/types.ts (9) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/imports.store.ts (4) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/import/claudeCode.ts (4) · import
│  ├─ app/lib/import/types.ts (9) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ◆ virtua/vue (7) · import
├─ app/components/settings/import/Project.vue (1) · view
│  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  ├─ app/components/settings/import/Folder.vue (2) · view
│  │  ├─ app/composables/forms/useImportFolder.ts (1) · import
│  │  │  ├─ ↪ app/composables/environment/useRecentFolders.ts (2) · import
│  │  │  ├─ ↪ app/composables/platform/useFolderPicker.ts (6) · import
│  │  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  │  ├─ ↪ modules/platform/desktop.ts (35) · import
│  │  │  └─ ◆ vue (240) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  │  └─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ app/composables/forms/useImportScan.ts (3) · import
│  ├─ ↪ app/lib/import/project.ts (4) · import
│  ├─ ↪ app/stores/imports.store.ts (4) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
├─ app/components/settings/import/Source.vue (1) · view
│  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  ├─ ↪ app/components/settings/CheckSwitch.vue (4) · view
│  ├─ ↪ app/components/settings/import/Actions.vue (2) · view
│  ├─ ↪ app/components/settings/import/Folder.vue (2) · view
│  ├─ ↪ app/components/settings/import/Run.vue (2) · view
│  ├─ ↪ app/components/settings/import/Selection.vue (2) · view
│  ├─ ↪ app/composables/forms/useImportForm.ts (2) · import
│  ├─ ↪ app/lib/import/sources.ts (4) · import
│  ├─ ↪ app/lib/import/types.ts (9) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
├─ app/composables/forms/useImportScan.ts (3) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  └─ ◆ vue (240) · import
├─ app/lib/import/sources.ts (4) · type
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/agent/v1/import_sources_pb.ts (3) · type
│  ├─ ↪ app/lib/import/stream.ts (3) · import
│  ├─ ↪ app/lib/import/types.ts (9) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/rpc/runtime/client.ts (19) · import
│  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
├─ ↪ app/stores/connection.store.ts (75) · auto
├─ ↪ app/stores/imports.store.ts (4) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/settings/models/Images.vue · 97 edges</summary>

```text
app/components/settings/models/Images.vue
├─ ↪ app/components/settings/AddButton.vue (10) · view
├─ ↪ app/components/settings/Scope.vue (6) · view
├─ app/components/settings/images/Providers.vue (1) · view
│  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ app/components/settings/images/Endpoint.vue (1) · view
│  │  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  │  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/stores/models.store.ts (3) · auto
│  │  ├─ ↪ app/stores/session.store.ts (95) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/rpc/runtime/localModels.ts (8) · type
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  │  └─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ ↪ app/components/settings/models/Card.vue (2) · view
│  ├─ ↪ app/components/settings/models/Custom.vue (3) · view
│  ├─ ↪ app/components/settings/provider/Entry.vue (11) · view
│  ├─ ↪ app/components/settings/provider/Group.vue (3) · view
│  ├─ ↪ app/components/settings/provider/Tile.vue (7) · view
│  ├─ app/composables/settings/useImageModelEditors.ts (3) · type
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/lib/images/types.ts (5) · type
│  │  ├─ ↪ app/lib/providers/amount.ts (4) · import
│  │  ├─ ↪ app/stores/images.store.ts (2) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/settings/useProviderCatalog.ts (3) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/rpc/runtime/localModels.ts (8) · type
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ app/components/settings/models/ImageAdd.vue (1) · view
│  ├─ app/components/settings/models/ImageRoles.vue (2) · view
│  │  └─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ app/components/settings/models/Results.vue (2) · view
│  │  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  │  ├─ ↪ app/lib/providers/types.ts (37) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  │  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ app/lib/images/types.ts (5) · type
│  │  ├─ app/gen/harness/llm/v1/images_pb.ts (2) · type
│  │  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  │  └─ ↪ app/gen/harness/llm/v1/providers_pb.ts (9) · import+type
│  │  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
│  ├─ app/lib/providers/amount.ts (4) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/stores/providers.store.ts (13) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  └─ ◆ vue (240) · import
├─ app/components/settings/models/ImageRow.vue (1) · view
│  ├─ ↪ app/components/settings/models/ImageRoles.vue (2) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/composables/settings/useImageModelEditors.ts (3) · type
│  ├─ ↪ app/lib/images/types.ts (5) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  ├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  └─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
├─ app/composables/settings/useImageSettings.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/settings/useImageModelEditors.ts (3) · import
│  ├─ ↪ app/lib/images/types.ts (5) · type
│  ├─ app/stores/images.store.ts (2) · auto
│  │  ├─ ↪ app/gen/harness/llm/v1/images_pb.ts (2) · import
│  │  ├─ ↪ app/gen/harness/llm/v1/providers_pb.ts (9) · import
│  │  ├─ ↪ app/lib/images/types.ts (5) · type
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  └─ ◆ pinia (54) · import
│  ├─ app/stores/models.store.ts (3) · auto
│  │  ├─ ↪ app/lib/operations.ts (18) · import
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  └─ ◆ pinia (54) · import
│  ├─ ↪ app/stores/preferences.store.ts (6) · auto
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/rpc/runtime/localModels.ts (8) · type
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/settings/models/Providers.vue · 44 edges</summary>

```text
app/components/settings/models/Providers.vue
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/models/Card.vue (2) · view ↓
├─ app/components/settings/models/Classifier.vue (1) · view ↓
├─ app/components/settings/models/Custom.vue (3) · view
│  ├─ ↪ app/components/settings/provider/Form.vue (6) · view
│  ├─ ↪ app/lib/providers/types.ts (37) · import+type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ app/components/settings/models/Subscriptions.vue (2) · view ↓
├─ app/components/settings/models/Tuning.vue (1) · view ↓
├─ app/components/settings/provider/Group.vue (3) · view ↓
├─ app/composables/settings/useProviderCatalog.ts (3) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/stores/classifier.store.ts (3) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/providers.store.ts (13) · import
│  ├─ ↪ app/stores/searchSettings.store.ts (3) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/error.ts (83) · import
├─ app/lib/providers/types.ts (37) · type
│  ├─ app/gen/harness/llm/v1/gateway_pb.ts (3) · type
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  ├─ ↪ app/gen/harness/common/v1/errors_pb.ts (3) · import+type
│  │  └─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · import+type
│  ├─ ↪ app/gen/harness/llm/v1/providers_pb.ts (9) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
├─ ↪ app/stores/device.store.ts (12) · auto
├─ app/stores/providers.store.ts (13) · auto
│  ├─ ↪ app/gen/harness/llm/v1/providers_pb.ts (9) · import
│  ├─ ↪ app/lib/operations.ts (18) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  ├─ ↪ app/lib/sharedRead.ts (9) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/settings/models/Card.vue · 97 edges</summary>

```text
app/components/settings/models/Card.vue
├─ app/components/settings/models/Balance.vue (1) · type+view
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/limits/types.ts (5) · type
│  ├─ ↪ app/lib/providers/amount.ts (4) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/stores/limits.store.ts (2) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ app/components/settings/models/Credentials.vue (1) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/stores/providers.store.ts (13) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ ↪ app/components/settings/models/Custom.vue (3) · view
├─ app/components/settings/models/Discovery.vue (1) · type+view
│  ├─ ↪ app/components/settings/models/Results.vue (2) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  ├─ app/composables/settings/useProviderModels.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  │  ├─ ↪ app/composables/settings/useProviderRemoval.ts (3) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/providers/types.ts (37) · type
│  │  ├─ ↪ app/stores/providers.store.ts (13) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ app/components/settings/models/Enabled.vue (1) · type+view
│  ├─ app/components/settings/models/Efforts.vue (1) · view
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  └─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ app/composables/settings/useEnabledModels.ts (1) · import
│  │  ├─ ↪ app/composables/session/useSessionDefaults.ts (4) · auto
│  │  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  │  ├─ ↪ app/lib/providers/types.ts (37) · type
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/stores/providers.store.ts (13) · auto
│  │  ├─ ↪ app/stores/session.store.ts (95) · auto
│  │  ├─ ↪ app/utils/composer.ts (29) · import
│  │  └─ ◆ vue (240) · import
│  ├─ app/composables/settings/useModelPricing.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  │  ├─ ↪ app/lib/providers/amount.ts (4) · import
│  │  ├─ ↪ app/lib/providers/types.ts (37) · type
│  │  ├─ ↪ app/stores/providers.store.ts (13) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  ├─ app/composables/settings/useProviderRemoval.ts (3) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/providers/types.ts (37) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · auto
│  │  ├─ ↪ app/stores/providers.store.ts (13) · auto
│  │  ├─ ↪ app/stores/recovery.store.ts (8) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/stores/providers.store.ts (13) · auto
│  ├─ ↪ app/utils/composer.ts (29) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/form/level-slider/LevelSlider.vue (2) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
│  └─ ◆ vue (240) · import
├─ ↪ app/components/settings/provider/Choice.vue (3) · view
├─ ↪ app/components/settings/provider/Remove.vue (22) · view
├─ app/composables/settings/useProviderCard.ts (8) · import
│  ├─ ↪ app/composables/connections/useConnectionActions.ts (7) · import
│  ├─ ↪ app/composables/settings/useProviderRemoval.ts (3) · import
│  ├─ ↪ app/gen/harness/llm/v1/providers_pb.ts (9) · type
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/stores/providers.store.ts (13) · auto
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/providers/types.ts (37) · type
├─ ↪ app/stores/connection.store.ts (75) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/settings/models/Classifier.vue · 20 edges</summary>

```text
app/components/settings/models/Classifier.vue
├─ ↪ app/components/settings/AddDialog.vue (20) · view
├─ ↪ app/components/settings/Scope.vue (6) · view
├─ app/components/settings/models/Picker.vue (3) · view
│  ├─ ↪ app/components/composer/Models.vue (3) · view
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/lib/session/catalog.ts (8) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  └─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
├─ ↪ app/lib/providers/types.ts (37) · import
├─ app/stores/classifier.store.ts (3) · auto
│  ├─ ↪ app/lib/providers/settings.ts (2) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
└─ ↪ modules/ui/components/form/select/Select.vue (35) · view
```

</details>

<details>
<summary>app/components/settings/models/Subscriptions.vue · 45 edges</summary>

```text
app/components/settings/models/Subscriptions.vue
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/models/Plan.vue (1) · view
│  ├─ ↪ app/components/settings/provider/Entry.vue (11) · view
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/gen/harness/agent/v1/localmodels_pb.ts (8) · type
│  ├─ ↪ app/lib/providers/subscriptions.ts (3) · import
│  ├─ ↪ app/stores/subscription.store.ts (4) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ app/components/settings/models/Subscription.vue (1) · view
│  ├─ ↪ app/components/settings/provider/Entry.vue (11) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/components/settings/provider/Tile.vue (7) · view
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/gen/harness/agent/v1/localmodels_pb.ts (8) · type
│  ├─ ↪ app/lib/providers/subscriptions.ts (3) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · import
│  ├─ ↪ app/lib/session/catalog.ts (8) · type
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  ├─ ↪ app/stores/subscription.store.ts (4) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ ↪ app/components/settings/provider/Entry.vue (11) · view
├─ ↪ app/components/settings/provider/Filter.vue (5) · view
├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
├─ ↪ app/gen/harness/agent/v1/localmodels_pb.ts (8) · type
├─ ↪ app/stores/connection.store.ts (75) · import
├─ app/stores/subscription.store.ts (4) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ↪ app/composables/settings/useAppearance.ts (17) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/agent/v1/localmodels_pb.ts (8) · type
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  ├─ ↪ app/themes/page.ts (3) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
└─ ↪ modules/ui/components/element/button/Button.vue (140) · view
```

</details>

<details>
<summary>app/components/settings/models/Tuning.vue · 23 edges</summary>

```text
app/components/settings/models/Tuning.vue
├─ ↪ app/components/settings/models/Picker.vue (3) · view
├─ app/components/settings/models/Slots.vue (1) · view
│  ├─ ↪ app/components/settings/Scope.vue (6) · view
│  ├─ ↪ app/components/settings/models/Picker.vue (3) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · import+type
│  ├─ ↪ app/stores/device.store.ts (12) · auto
│  ├─ ↪ app/stores/providers.store.ts (13) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
├─ ↪ app/lib/providers/types.ts (37) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
```

</details>

<details>
<summary>app/components/settings/provider/Group.vue · 87 edges</summary>

```text
app/components/settings/provider/Group.vue
├─ app/components/settings/models/Acp.vue (1) · view
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ app/components/settings/provider/Entry.vue (11) · view
│  ├─ ↪ app/components/settings/provider/Filter.vue (5) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ app/composables/settings/useAcpRegistry.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · type
│  │  ├─ app/stores/acp.store.ts (1) · import
│  │  │  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · type
│  │  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  │  │  ├─ ↪ app/lib/operations.ts (18) · import
│  │  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  │  └─ ◆ pinia (54) · import
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/session.store.ts (95) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
│  ├─ ↪ app/lib/limits/format.ts (4) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ app/components/settings/models/Local.vue (1) · view
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ app/components/settings/provider/Entry.vue (11) · view
│  ├─ ↪ app/components/settings/provider/Filter.vue (5) · view
│  ├─ ↪ app/components/settings/provider/Form.vue (6) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ app/composables/settings/useLocalModels.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  │  ├─ ↪ app/stores/device.store.ts (12) · auto
│  │  ├─ ↪ app/stores/models.store.ts (3) · auto
│  │  ├─ ↪ modules/rpc/runtime/localModels.ts (8) · type
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/rpc/runtime/localModels.ts (8) · type
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ app/components/settings/models/PlanKey.vue (1) · view
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ app/components/settings/provider/Field.vue (2) · view
│  │  ├─ ↪ app/lib/providers/types.ts (37) · type
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
│  │  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  │  └─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  ├─ ↪ app/components/settings/provider/Form.vue (6) · view
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/gen/harness/agent/v1/localmodels_pb.ts (8) · type
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/subscription.store.ts (4) · import
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ app/components/settings/models/Subscriptions.vue (2) · view
├─ app/components/settings/provider/Connect.vue (1) · view
│  ├─ ↪ app/components/settings/provider/Field.vue (2) · view
│  ├─ ↪ app/components/settings/provider/Form.vue (6) · view
│  ├─ ↪ app/lib/providers/types.ts (37) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ ↪ app/components/settings/provider/Entry.vue (11) · view
├─ ↪ app/components/settings/provider/Filter.vue (5) · view
├─ ↪ app/components/settings/provider/Tile.vue (7) · view
├─ ↪ app/gen/harness/agent/v1/localmodels_pb.ts (8) · type
├─ ↪ app/lib/error.ts (83) · import
├─ app/lib/providers/subscriptions.ts (3) · import
├─ ↪ app/lib/providers/types.ts (37) · import
├─ ↪ app/stores/providers.store.ts (13) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
└─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
```

</details>

<details>
<summary>app/components/settings/policy/Frame.vue · 34 edges</summary>

```text
app/components/settings/policy/Frame.vue
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/policy/Entries.vue (1) · view
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
├─ app/components/settings/policy/Notice.vue (2) · view
│  ├─ ↪ app/lib/enterprise/policy.ts (3) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  └─ ◆ vue (240) · import
├─ app/components/settings/policy/Sections.vue (1) · import
│  ├─ ↪ app/composables/settings/usePolicyForm.ts (2) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
├─ app/composables/settings/usePolicyForm.ts (2) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ ↪ app/lib/enterprise/policy.ts (3) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ app/stores/enterprise.store.ts (11) · auto
│  └─ ◆ vue (240) · import
├─ app/lib/enterprise/policy.ts (3) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
└─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (9) · view
```

</details>

<details>
<summary>app/components/settings/search/Frame.vue · 55 edges</summary>

```text
app/components/settings/search/Frame.vue
├─ ↪ app/components/settings/AddDialog.vue (20) · view
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/provider/Choice.vue (3) · view
│  ├─ ↪ app/components/settings/Scope.vue (6) · view
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/stores/classifier.store.ts (3) · auto
│  ├─ ↪ app/stores/searchSettings.store.ts (3) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ ↪ app/components/settings/provider/Group.vue (3) · view
├─ app/components/settings/search/Card.vue (1) · view
│  ├─ ↪ app/components/settings/provider/Choice.vue (3) · view
│  ├─ app/components/settings/provider/Header.vue (1) · view
│  │  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  │  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  │  ├─ ↪ app/lib/providers/types.ts (37) · type
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  │  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  ├─ app/components/settings/search/Options.vue (1) · view
│  │  ├─ ↪ app/lib/providers/types.ts (37) · type
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  │  └─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ app/composables/settings/useProviderCatalog.ts (3) · import
├─ app/gen/harness/llm/v1/providers_pb.ts (9) · type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · import+type
│  └─ ↪ app/gen/harness/llm/v1/gateway_pb.ts (3) · import+type
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/lib/providers/types.ts (37) · import+type
├─ ↪ app/stores/providers.store.ts (13) · auto
├─ app/stores/searchSettings.store.ts (3) · auto
│  ├─ app/lib/providers/settings.ts (2) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/providers/types.ts (37) · type
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/settings/sessions/Frame.vue · 55 edges</summary>

```text
app/components/settings/sessions/Frame.vue
├─ ↪ app/components/settings/policy/Notice.vue (2) · view
├─ app/components/settings/sessions/Agents.vue (1) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/stores/preferences.store.ts (6) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
│  └─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
├─ app/components/settings/sessions/Compaction.vue (1) · view
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
│  ├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (9) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
├─ app/components/settings/sessions/Modes.vue (1) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/session/useSessionDefaults.ts (4) · auto
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/composables/settings/useSettingsRead.ts (9) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/stores/users.store.ts (9) · auto
│  ├─ ↪ app/utils/composer.ts (29) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  └─ ◆ vue (240) · import
├─ app/components/settings/sessions/PullRequests.vue (1) · view
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
├─ app/components/settings/sessions/Tools.vue (1) · view
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
├─ app/composables/session/useSessionDefaults.ts (4) · auto
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ app/utils/composer.ts (29) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
```

</details>

<details>
<summary>app/components/settings/sessions/Hooks.vue · 17 edges</summary>

```text
app/components/settings/sessions/Hooks.vue
├─ app/composables/settings/useHookSettings.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ app/composables/settings/useSettingsRead.ts (9) · import
│  ├─ ↪ app/stores/device.store.ts (12) · import
│  ├─ ↪ app/stores/recovery.store.ts (8) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
```

</details>

<details>
<summary>app/components/settings/sessions/Memory.vue · 21 edges</summary>

```text
app/components/settings/sessions/Memory.vue
├─ app/composables/settings/useMemorySettings.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/composables/settings/useSettingsRead.ts (9) · import
│  ├─ ↪ app/lib/library/types.ts (24) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ app/stores/memory.store.ts (1) · import
│  │  ├─ ↪ app/lib/library/types.ts (24) · type
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  └─ ◆ pinia (54) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
```

</details>

<details>
<summary>app/components/settings/sessions/Sandbox.vue · 16 edges</summary>

```text
app/components/settings/sessions/Sandbox.vue
├─ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/preferences.store.ts (6) · import
│  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/settings/useSettingsRead.ts (9) · import
├─ ↪ app/stores/device.store.ts (12) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
```

</details>

<details>
<summary>app/components/settings/speech/Frame.vue · 48 edges</summary>

```text
app/components/settings/speech/Frame.vue
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ app/components/settings/speech/Kind.vue (1) · view
│  ├─ ↪ app/components/settings/AddButton.vue (10) · view
│  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  ├─ ↪ app/components/settings/provider/Entry.vue (11) · view
│  ├─ ↪ app/components/settings/provider/Form.vue (6) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/components/settings/provider/Tile.vue (7) · view
│  ├─ app/composables/settings/useSpeechChoices.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useSpeechProviders.ts (2) · type
│  │  ├─ ↪ app/composables/speech/useReadAloud.ts (3) · auto
│  │  ├─ ↪ app/lib/speech/types.ts (10) · import
│  │  ├─ ↪ app/stores/speech.store.ts (5) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  ├─ ↪ modules/ui/types.ts (28) · type
│  │  └─ ◆ vue (240) · import
│  ├─ app/composables/settings/useSpeechProviders.ts (2) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · import
│  │  ├─ ↪ app/gen/harness/speech/v1/speech_pb.ts (4) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/speech/types.ts (10) · type
│  │  ├─ ↪ app/stores/speech.store.ts (5) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/speech/useReadAloud.ts (3) · auto
│  ├─ ↪ app/lib/speech/types.ts (10) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
│  ├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (9) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
├─ ↪ app/lib/error.ts (83) · import
├─ app/lib/speech/types.ts (10) · type
│  ├─ ↪ app/gen/harness/agent/v1/speech_pb.ts (3) · type
│  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
├─ app/stores/speech.store.ts (5) · auto
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/speech/v1/speech_pb.ts (4) · import
│  ├─ ↪ app/lib/operations.ts (18) · import
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  ├─ ↪ app/lib/speech/types.ts (10) · type
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
```

</details>

<details>
<summary>app/components/settings/users/Frame.vue · 83 edges</summary>

```text
app/components/settings/users/Frame.vue
├─ ↪ app/components/settings/AddButton.vue (10) · view
├─ ↪ app/components/settings/AddDialog.vue (20) · view
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ ↪ app/components/settings/Secret.vue (2) · view
├─ app/components/settings/users/Connections.vue (1) · view
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ app/composables/settings/useActionConfirmation.ts (6) · import
│  ├─ app/composables/users/useUserConnections.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  │  ├─ ↪ app/gen/harness/auth/v1/admin_pb.ts (8) · type
│  │  ├─ ↪ app/stores/users.store.ts (9) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/account/time.ts (4) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ app/components/settings/users/Fields.vue (1) · view
│  ├─ ↪ app/composables/users/useRoles.ts (5) · auto
│  ├─ ↪ app/composables/users/useUserActions.ts (2) · import
│  ├─ ↪ app/lib/users/types.ts (15) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ app/components/settings/users/Groups.vue (1) · view
│  ├─ ↪ app/components/settings/AddButton.vue (10) · view
│  ├─ ↪ app/components/settings/AddDialog.vue (20) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/components/settings/users/Quota.vue (3) · view
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ ↪ app/composables/users/useDirectoryEditor.ts (2) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ app/lib/users/types.ts (15) · type
│  ├─ ↪ app/stores/enterprise.store.ts (11) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/layout/disclosure-row/DisclosureRow.vue (3) · view
│  └─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
├─ app/components/settings/users/Limits.vue (1) · view
│  ├─ ↪ app/components/settings/Loader.vue (25) · view
│  ├─ ↪ app/components/settings/users/Quota.vue (3) · view
│  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/enterprise.store.ts (11) · auto
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ app/composables/users/useUserActions.ts (2) · import
│  ├─ ◆ @bufbuild/protobuf (115) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ app/composables/users/useDirectorySelection.ts (2) · import
│  │  ├─ ↪ app/composables/settings/useActionConfirmation.ts (6) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/users/useRoles.ts (5) · auto
│  ├─ ↪ app/composables/users/useUserDirectory.ts (2) · type
│  ├─ ↪ app/gen/harness/auth/v1/admin_pb.ts (8) · import
│  ├─ ↪ app/lib/users/types.ts (15) · type
│  ├─ ↪ app/stores/enterprise.store.ts (11) · import
│  ├─ ↪ app/stores/users.store.ts (9) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/platform/download.ts (6) · import
│  └─ ◆ vue (240) · import
├─ app/composables/users/useUserDirectory.ts (2) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/sharedRead.ts (9) · import
│  ├─ ↪ app/lib/users/types.ts (15) · type
│  ├─ ↪ app/stores/users.store.ts (9) · auto
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/account/time.ts (4) · import
├─ app/lib/users/types.ts (15) · type
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/data/avatar/Avatar.vue (3) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ ↪ modules/ui/components/layout/disclosure-row/DisclosureRow.vue (3) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/settings/users/Roles.vue · 44 edges</summary>

```text
app/components/settings/users/Roles.vue
├─ ↪ app/components/settings/AddButton.vue (10) · view
├─ ↪ app/components/settings/AddDialog.vue (20) · view
├─ ↪ app/components/settings/Loader.vue (25) · view
├─ ↪ app/components/settings/provider/Remove.vue (22) · view
├─ app/components/settings/users/Quota.vue (3) · view
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ app/composables/users/useAccess.ts (10) · auto
├─ app/composables/users/useDirectoryEditor.ts (2) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (18) · import
│  ├─ ↪ app/composables/users/useDirectorySelection.ts (2) · import
│  └─ ◆ vue (240) · import
├─ app/composables/users/useRoles.ts (5) · auto
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ app/stores/access.store.ts (3) · import
│  └─ ◆ pinia (54) · import
├─ ↪ app/lib/enterprise/types.ts (21) · import
├─ app/stores/enterprise.store.ts (11) · auto
│  ├─ app/gen/harness/auth/v1/billing_pb.ts (2) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  └─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import+type
│  ├─ ↪ app/gen/harness/auth/v1/directory_pb.ts (10) · import
│  ├─ app/gen/harness/auth/v1/mfa_pb.ts (3) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  └─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import+type
│  ├─ ↪ app/gen/harness/auth/v1/roles_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/auth/v1/sso_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (6) · import
│  ├─ ↪ app/lib/mcp/types.ts (9) · type
│  ├─ ↪ app/lib/operations.ts (18) · import
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  └─ ◆ pinia (54) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (32) · view
```

</details>

<details>
<summary>app/components/ssh/HostBar.vue · 16 edges</summary>

```text
app/components/ssh/HostBar.vue
├─ app/components/ssh/ConnectModal.vue (3) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/gen/harness/agent/v1/ssh_hosts_pb.ts (6) · import
│  ├─ ↪ app/lib/ssh/index.ts (7) · import
│  ├─ ↪ app/stores/ssh.store.ts (10) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ app/lib/ssh/index.ts (7) · import
├─ ↪ app/stores/ssh.store.ts (10) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/web/Console.vue · 30 edges</summary>

```text
app/components/web/Console.vue
├─ app/components/app/Brand.vue (4) · view
│  ├─ ↪ app/composables/settings/useAppearance.ts (17) · import
│  ├─ ↪ app/gen/harness/auth/v1/directory_pb.ts (10) · type
│  ├─ app/lib/serverLogo.ts (2) · import
│  ├─ ↪ app/stores/branding.store.ts (4) · auto
│  ├─ ↪ app/themes/index.ts (16) · type
│  └─ ↪ modules/ui/components/brand/mark/Mark.vue (6) · view
├─ ↪ app/components/settings/Page.vue (2) · view
├─ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  └─ ◆ vue (240) · import
├─ app/composables/platform/useWebConsole.ts (1) · import
│  ├─ app/composables/users/useAccess.ts (10) · auto
│  │  ├─ app/stores/access.store.ts (3) · import
│  │  │  ├─ ◆ @connectrpc/connect (30) · import
│  │  │  ├─ ↪ app/lib/enterprise/types.ts (21) · import+type
│  │  │  ├─ ↪ app/stores/session.store.ts (95) · import
│  │  │  ├─ ◆ pinia (54) · import
│  │  │  └─ ◆ vue (240) · import
│  │  └─ ◆ pinia (54) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/platform/endpoint.ts (4) · type
│  ├─ modules/platform/web.ts (1) · import
│  │  └─ ↪ modules/platform/endpoint.ts (4) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/wordmark/Wordmark.vue (6) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
└─ ↪ modules/ui/components/form/input/Input.vue (62) · view
```

</details>

<details>
<summary>app/composables/notifications/useTurnNotifications.ts · 12 edges</summary>

```text
app/composables/notifications/useTurnNotifications.ts
├─ app/lib/session/notification.ts (1) · import
│  ├─ app/lib/session/transcript/items.ts (3) · import
│  │  └─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ app/lib/speech/speakable.ts (3) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ app/lib/session/notificationSound.ts (1) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ app/lib/sound.ts (4) · type
├─ ↪ app/lib/sound.ts (4) · import
├─ ↪ app/stores/session.store.ts (95) · auto
└─ ↪ modules/platform/desktop.ts (35) · import
```

</details>

<details>
<summary>app/composables/platform/useDesktopStartup.ts · 26 edges</summary>

```text
app/composables/platform/useDesktopStartup.ts
├─ app/composables/navigation/useDeepLinks.ts (3) · auto
│  ├─ ↪ app/composables/composer/useComposerDraft.ts (2) · import
│  ├─ ↪ app/lib/deeplink.ts (3) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  └─ ↪ modules/platform/desktop.ts (35) · import
├─ app/composables/platform/useAppUpdate.ts (4) · auto
│  ├─ ↪ app/composables/platform/useRunningWork.ts (2) · auto
│  ├─ app/lib/releases.ts (3) · import
│  ├─ app/stores/preferences.store.ts (6) · import
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  ├─ ↪ app/lib/sharedRead.ts (9) · import
│  │  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  │  ├─ ◆ pinia (54) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ ◆ vue (240) · import
├─ app/composables/platform/useRunningWork.ts (2) · auto
│  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  └─ ↪ app/stores/session.store.ts (95) · auto
├─ app/composables/platform/useSidecarMonitor.ts (1) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · import
├─ ↪ modules/platform/desktop.ts (35) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/stores/branding.store.ts · 25 edges</summary>

```text
app/stores/branding.store.ts
├─ ↪ app/composables/settings/useAppearance.ts (17) · import
├─ app/gen/harness/auth/v1/directory_pb.ts (10) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ app/gen/harness/auth/v1/admin_pb.ts (8) · import+type
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import+type
│  │  ├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import+type
│  │  └─ app/gen/harness/auth/v1/limits_policy_pb.ts (1) · import+type
│  │     ├─ ◆ @bufbuild/protobuf (115) · type
│  │     ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │     └─ ↪ app/gen/harness/llm/v1/limits_pb.ts (4) · import+type
│  └─ app/gen/harness/auth/v1/auth_pb.ts (13) · import+type
│     ├─ ◆ @bufbuild/protobuf (115) · type
│     ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│     └─ ↪ app/gen/harness/common/v1/object_pb.ts (5) · import+type
├─ ↪ app/lib/error.ts (83) · import
├─ app/lib/session/client.ts (34) · import
│  ├─ ↪ app/lib/sharedRead.ts (9) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  └─ ◆ vue (240) · import
├─ ◆ pinia (54) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/stores/session.store.ts · 59 edges</summary>

```text
app/stores/session.store.ts
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
├─ app/lib/session/commands.ts (1) · import ↓
├─ app/lib/session/connection.ts (1) · import ↓
├─ app/lib/session/creation.ts (1) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/options.ts (2) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ app/lib/session/history.ts (1) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/tree.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ app/lib/session/lifecycle.ts (11) · import
├─ app/lib/session/list.ts (1) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/metadata.ts (2) · import
│  ├─ app/lib/session/protocol/status.ts (2) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  │  └─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ app/lib/session/metadata.ts (2) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ app/lib/session/options.ts (2) · import ↓
├─ app/lib/session/outbox.ts (1) · import ↓
├─ app/lib/session/preferences.ts (1) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/stores/recovery.store.ts (8) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ app/lib/session/reducer.ts (8) · import ↓
├─ app/lib/session/requests.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ app/lib/session/streams.ts (3) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/subscription.ts (2) · import
│  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ app/lib/session/subscription.ts (2) · import ↓
├─ app/lib/session/turnActions.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/streams.ts (3) · import
│  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ ↪ modules/platform/identity.ts (6) · import
└─ ◆ pinia (54) · import
```

</details>

<details>
<summary>app/lib/session/commands.ts · 65 edges</summary>

```text
app/lib/session/commands.ts
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
├─ ↪ app/lib/session/delivery.ts (6) · import
├─ app/lib/session/inlineShells.ts (1) · import
└─ modules/rpc/runtime/types.ts (31) · type
   ├─ app/gen/harness/agent/v1/agent_commands.ts (2) · type
   │  ├─ ◆ @connectrpc/connect (30) · type
   │  └─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
   ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
   ├─ ↪ app/gen/harness/agent/v1/device_settings_pb.ts (3) · type
   ├─ ↪ app/gen/harness/agent/v1/managed_policy_pb.ts (2) · type
   ├─ ↪ app/gen/harness/agent/v1/pr_create_pb.ts (3) · type
   ├─ ↪ app/gen/harness/agent/v1/sandbox_pb.ts (2) · type
   ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (9) · type
   ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · type
   ├─ app/lib/browser/types.ts (4) · type
   │  ├─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · type
   │  ├─ app/lib/browser/connection.ts (6) · type
   │  │  ├─ ◆ @bufbuild/protobuf (115) · import
   │  │  ├─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · import
   │  │  ├─ ↪ app/lib/browser/state.ts (8) · import
   │  │  ├─ modules/rpc/runtime/socket.retry.ts (2) · import
   │  │  └─ modules/rpc/runtime/socket.ts (2) · import
   │  └─ ↪ app/lib/browser/state.ts (8) · import+type
   ├─ app/lib/doctor.ts (3) · type
   │  └─ ↪ app/gen/harness/agent/v1/doctor_pb.ts (2) · import
   ├─ ↪ app/lib/enterprise/types.ts (21) · type
   ├─ ↪ app/lib/files/sessionDiff.ts (8) · type
   ├─ app/lib/files/types.ts (8) · type
   ├─ app/lib/import/claudeCode.ts (4) · type
   │  ├─ ↪ app/lib/import/types.ts (9) · import+type
   │  └─ ↪ modules/locales/runtime.ts (354) · import
   ├─ ↪ app/lib/import/project.ts (4) · type
   ├─ ↪ app/lib/import/sources.ts (4) · type
   ├─ ↪ app/lib/inbox/types.ts (7) · type
   ├─ ↪ app/lib/issues/types.ts (27) · type
   ├─ ↪ app/lib/library/types.ts (24) · type
   ├─ app/lib/limits/types.ts (5) · type
   │  ├─ ↪ app/gen/harness/llm/v1/limits_pb.ts (4) · type
   │  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
   ├─ ↪ app/lib/plugins/types.ts (14) · type
   ├─ ↪ app/lib/providers/types.ts (37) · type
   ├─ ↪ app/lib/session/attachments.ts (13) · type
   ├─ ↪ app/lib/session/catalog.ts (8) · type
   ├─ ↪ app/lib/session/context.ts (6) · type
   ├─ ↪ app/lib/session/objects.ts (11) · type
   ├─ ↪ app/lib/session/slashCommands.ts (8) · type
   ├─ ↪ app/lib/session/types.ts (155) · type
   ├─ app/lib/sidechat/types.ts (4) · type
   │  └─ ↪ app/lib/session/types.ts (155) · type
   ├─ ↪ app/lib/speech/types.ts (10) · type
   ├─ app/lib/terminal/types.ts (2) · type
   │  └─ app/lib/terminal/connection.ts (4) · type
   │     ├─ ↪ modules/rpc/runtime/socket.retry.ts (2) · import
   │     └─ ↪ modules/rpc/runtime/socket.ts (2) · import
   ├─ ↪ app/lib/usage/types.ts (8) · type
   ├─ ↪ app/lib/users/types.ts (15) · type
   ├─ modules/rpc/runtime/client.ts (19) · type
   │  ├─ ◆ @bufbuild/protobuf (115) · type
   │  └─ ◆ @connectrpc/connect (30) · import
   ├─ ↪ modules/rpc/runtime/fields.ts (14) · type
   └─ modules/rpc/runtime/localModels.ts (8) · type
      ├─ ◆ @connectrpc/connect (30) · type
      ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
      ├─ ↪ app/gen/harness/agent/v1/localmodels_pb.ts (8) · import
      └─ ↪ modules/rpc/runtime/client.ts (19) · import
```

</details>

<details>
<summary>app/lib/session/connection.ts · 9 edges</summary>

```text
app/lib/session/connection.ts
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
├─ ↪ app/gen/harness/agent/v1/ssh_hosts_pb.ts (6) · import
├─ ↪ app/lib/session/lifecycle.ts (11) · import
├─ ↪ app/lib/session/objects.ts (11) · import
├─ ↪ app/lib/ssh/index.ts (7) · import
├─ ↪ app/stores/recovery.store.ts (8) · import
├─ ↪ app/stores/ssh.store.ts (10) · import
├─ modules/rpc/runtime/index.ts (2) · import ↓
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>modules/rpc/runtime/index.ts · 4 edges</summary>

```text
modules/rpc/runtime/index.ts
├─ modules/rpc/runtime/connect.ts (1) · import ↓
├─ ↪ modules/rpc/runtime/localModels.ts (8) · import+type
├─ ↪ modules/rpc/runtime/token.ts (2) · import
└─ ↪ modules/rpc/runtime/types.ts (31) · type
```

</details>

<details>
<summary>modules/rpc/runtime/connect.ts · 122 edges</summary>

```text
modules/rpc/runtime/connect.ts
├─ ◆ @connectrpc/connect (30) · type
├─ ◆ @connectrpc/connect-web (1) · import
├─ ↪ app/gen/harness/agent/v1/agent_commands.ts (2) · import
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
├─ ↪ app/gen/harness/agent/v1/computer_use_pb.ts (5) · type
├─ ↪ app/gen/harness/agent/v1/hooks_pb.ts (3) · import
├─ ↪ app/gen/harness/agent/v1/session_links_pb.ts (4) · import
├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import
├─ ↪ app/gen/harness/cloud/v1/cloud_pb.ts (10) · import
├─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · import
├─ app/lib/browser/connect.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (115) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · import
│  ├─ ↪ app/lib/browser/connection.ts (6) · import
│  ├─ ↪ app/lib/browser/types.ts (4) · import
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ ↪ app/lib/doctor.ts (3) · import
├─ app/lib/enterprise/connect.ts (1) · import ↓
├─ app/lib/files/connect.ts (2) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/agent/v1/files_pb.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/session_diff_pb.ts (4) · import
│  ├─ ↪ app/lib/files/sessionDiff.ts (8) · type
│  ├─ ↪ app/lib/files/types.ts (8) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ ↪ app/lib/files/sessionDiff.ts (8) · type
├─ app/lib/import/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/agent/v1/import_pb.ts (5) · type
│  ├─ ↪ app/lib/import/claudeCode.ts (4) · type
│  ├─ ↪ app/lib/import/stream.ts (3) · import
│  ├─ ↪ app/lib/import/types.ts (9) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ ↪ app/lib/import/project.ts (4) · import
├─ ↪ app/lib/import/sources.ts (4) · import
├─ ↪ app/lib/inbox/types.ts (7) · type
├─ app/lib/issues/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/trackers_pb.ts (6) · import
│  ├─ ↪ app/gen/harness/library/v1/boards_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/library/v1/knowledge_connections_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/library/v1/projects_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (6) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ app/lib/library/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/library_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/library/v1/artifacts_pb.ts (3) · import+type
│  ├─ ↪ app/gen/harness/library/v1/knowledge_pb.ts (4) · import
│  ├─ app/lib/library/artifactUrl.ts (1) · import
│  ├─ ↪ app/lib/library/types.ts (24) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ app/lib/limits/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/auth/v1/admin_pb.ts (8) · import
│  ├─ ↪ app/gen/harness/llm/v1/limits_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/llm/v1/providers_pb.ts (9) · import
│  ├─ ↪ app/lib/limits/types.ts (5) · import+type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ ↪ app/lib/plugins/connect.ts (2) · import
├─ app/lib/providers/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · import
│  ├─ ↪ app/gen/harness/llm/v1/gateway_pb.ts (3) · type
│  ├─ ↪ app/gen/harness/llm/v1/providers_pb.ts (9) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ ↪ app/lib/session/attachments.ts (13) · import
├─ ↪ app/lib/session/computer.ts (6) · import
├─ ↪ app/lib/session/context.ts (6) · import
├─ ↪ app/lib/session/protocol/backgroundReason.ts (2) · import
├─ ↪ app/lib/session/slashCommands.ts (8) · type
├─ ↪ app/lib/session/types.ts (155) · type
├─ app/lib/sidechat/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/agent/v1/sidechat_pb.ts (2) · type
│  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/sidechat/types.ts (4) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ app/lib/speech/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/agent/v1/speech_pb.ts (3) · type
│  ├─ ↪ app/gen/harness/speech/v1/speech_pb.ts (4) · import
│  ├─ ↪ app/lib/speech/types.ts (10) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ app/lib/terminal/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/lib/terminal/connection.ts (4) · import
│  ├─ ↪ app/lib/terminal/types.ts (2) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ app/lib/usage/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ app/gen/harness/llm/v1/usage_pb.ts (1) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/lib/usage/types.ts (8) · import+type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ app/lib/users/connect.ts (2) · import
│  ├─ ◆ @connectrpc/connect (30) · import
│  ├─ ↪ app/gen/harness/auth/v1/admin_pb.ts (8) · import
│  ├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import
│  ├─ ↪ app/lib/session/protocol/permissionMode.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/users/types.ts (15) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ ↪ modules/rpc/runtime/localModels.ts (8) · import
├─ modules/rpc/runtime/server.monitor.ts (1) · import
│  └─ ◆ @connectrpc/connect (30) · import
└─ ↪ modules/rpc/runtime/types.ts (31) · type
```

</details>

<details>
<summary>app/lib/enterprise/connect.ts · 19 edges</summary>

```text
app/lib/enterprise/connect.ts
├─ ◆ @connectrpc/connect (30) · type
├─ ↪ app/gen/harness/auth/v1/admin_pb.ts (8) · type
├─ app/gen/harness/auth/v1/audit_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import
├─ ↪ app/gen/harness/auth/v1/billing_pb.ts (2) · import
├─ app/gen/harness/auth/v1/decision_log_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ app/gen/harness/auth/v1/directory_pb.ts (10) · import
├─ ↪ app/gen/harness/auth/v1/managed_policy_pb.ts (2) · import
├─ ↪ app/gen/harness/auth/v1/mfa_pb.ts (3) · import
├─ ↪ app/gen/harness/auth/v1/roles_pb.ts (3) · import
├─ ↪ app/gen/harness/auth/v1/sso_pb.ts (3) · import
├─ ↪ app/lib/enterprise/types.ts (21) · type
├─ ↪ app/lib/users/connect.ts (2) · import
├─ ↪ app/lib/users/types.ts (15) · type
└─ ↪ modules/rpc/runtime/client.ts (19) · import
```

</details>

<details>
<summary>app/lib/session/options.ts · 14 edges</summary>

```text
app/lib/session/options.ts
├─ ◆ @bufbuild/protobuf (115) · type
├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
├─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · import
├─ app/lib/session/catalog.ts (8) · type
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/lifecycle.ts (11) · import
├─ app/lib/session/protocol/permissionMode.ts (3) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ app/lib/session/protocol/names.ts (3) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/utils/composer.ts (29) · import
└─ ↪ modules/rpc/runtime/index.ts (2) · type
```

</details>

<details>
<summary>app/lib/session/outbox.ts · 10 edges</summary>

```text
app/lib/session/outbox.ts
├─ ◆ ../../shared/reactions.ts (3) · import
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
├─ app/lib/session/attachments.ts (13) · import
│  ├─ ◆ @bufbuild/protobuf (115) · import
│  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · import
│  ├─ ↪ app/lib/session/objects.ts (11) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/delivery.ts (6) · import
├─ ↪ app/lib/session/types.ts (155) · type
└─ ↪ modules/rpc/runtime/types.ts (31) · type
```

</details>

<details>
<summary>app/lib/session/reducer.ts · 50 edges</summary>

```text
app/lib/session/reducer.ts
├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import+type
├─ ↪ app/gen/harness/agent/v1/ide_pb.ts (2) · import
├─ ↪ app/gen/harness/agent/v1/real_browser_pb.ts (4) · import
├─ ↪ app/gen/harness/agent/v1/session_links_pb.ts (4) · import
├─ ↪ app/gen/harness/agent/v1/shell_pb.ts (2) · import+type
├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (9) · import
├─ ↪ app/gen/harness/agent/v1/workflows_pb.ts (4) · import
├─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · type
├─ ↪ app/lib/browser/state.ts (8) · import
├─ ↪ app/lib/session/attachments.ts (13) · import
├─ app/lib/session/computer.ts (6) · import
│  ├─ ↪ app/gen/harness/agent/v1/computer_use_pb.ts (5) · import+type
│  ├─ ↪ app/gen/harness/common/v1/object_pb.ts (5) · type
│  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · type
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/lib/session/objects.ts (11) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ app/lib/session/demo.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/demo_recording_pb.ts (2) · type
│  ├─ ↪ app/lib/session/computer.ts (6) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/links.ts (6) · import
├─ app/lib/session/protocol/backgroundReason.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/lib/session/protocol/names.ts (3) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/protocol/permissionMode.ts (3) · import
├─ ↪ app/lib/session/protocol/status.ts (2) · import
├─ app/lib/session/protocol/usageLimit.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/lib/session/protocol/names.ts (3) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ app/lib/session/question.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import+type
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/teamwork.ts (4) · import
├─ app/lib/session/transcript/assistant.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
│  ├─ ↪ app/lib/session/transcript/items.ts (3) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/transcript/items.ts (3) · import
├─ app/lib/session/transcript/runs.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/hooks_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/agent/v1/worktree_setup_pb.ts (2) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/turnState.ts (8) · import
├─ ↪ app/lib/session/types.ts (155) · type
└─ ↪ modules/locales/runtime.ts (354) · import
```

</details>

<details>
<summary>app/lib/session/subscription.ts · 11 edges</summary>

```text
app/lib/session/subscription.ts
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
├─ ↪ app/lib/session/lifecycle.ts (11) · import
├─ app/lib/session/pacing.ts (1) · import
├─ ↪ app/lib/session/reducer.ts (8) · import
├─ app/lib/session/replay.ts (1) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/types.ts (155) · type
└─ ↪ modules/rpc/runtime/types.ts (31) · type
```

</details>

<details>
<summary>app/components/prose/ProseA.vue · 33 edges</summary>

```text
app/components/prose/ProseA.vue
└─ app/composables/session/useSessionLinks.ts (4) · auto
   ├─ app/composables/navigation/useArtifactOpen.ts (5) · auto
   │  ├─ ↪ app/composables/panes/usePanes.ts (26) · auto
   │  ├─ ↪ app/composables/settings/useAppearance.ts (17) · import
   │  ├─ ↪ app/lib/http.ts (2) · import
   │  ├─ app/lib/library/artifactTheme.ts (2) · import
   │  │  ├─ ↪ app/lib/library/artifactAsk.ts (3) · import
   │  │  ├─ ↪ app/themes/index.ts (16) · type
   │  │  └─ ↪ app/themes/page.ts (3) · import
   │  ├─ ↪ app/lib/library/types.ts (24) · import
   │  ├─ ↪ app/stores/browser.store.ts (7) · import
   │  ├─ ↪ app/stores/connection.store.ts (75) · import
   │  ├─ ↪ app/stores/library.store.ts (10) · import
   │  ├─ ↪ app/stores/session.store.ts (95) · auto
   │  ├─ ↪ modules/locales/runtime.ts (354) · auto
   │  └─ ↪ modules/platform/desktop.ts (35) · import
   ├─ app/composables/panes/usePanes.ts (26) · auto
   │  ├─ ↪ app/composables/panes/usePaneFullscreen.ts (3) · import
   │  ├─ ↪ app/lib/panes/registry.ts (11) · type
   │  ├─ ↪ app/lib/panes/storage.ts (2) · import
   │  ├─ ↪ app/stores/session.store.ts (95) · auto
   │  ├─ ↪ modules/platform/desktop.ts (35) · import
   │  └─ ◆ vue (240) · import
   ├─ app/lib/http.ts (2) · import
   ├─ app/lib/library/artifactAsk.ts (3) · import
   ├─ app/stores/browser.store.ts (7) · import
   │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
   │  ├─ ↪ app/gen/harness/agent/v1/real_browser_pb.ts (4) · import
   │  ├─ app/lib/operations.ts (18) · import
   │  ├─ ↪ app/lib/session/client.ts (34) · import
   │  └─ ◆ pinia (54) · import
   ├─ ↪ app/stores/session.store.ts (95) · auto
   └─ ↪ modules/platform/desktop.ts (35) · import
```

</details>

<details>
<summary>app/components/prose/ProseChatLink.vue · 24 edges</summary>

```text
app/components/prose/ProseChatLink.vue
├─ ↪ app/components/prose/ProseA.vue (2) · view
├─ ↪ app/composables/session/useSessionLinks.ts (4) · auto+import
├─ app/composables/settings/useAppearance.ts (17) · auto
│  ├─ ↪ app/gen/harness/auth/v1/directory_pb.ts (10) · type
│  ├─ app/themes/import.ts (4) · import
│  │  ├─ ↪ app/gen/harness/auth/v1/directory_pb.ts (10) · type
│  │  ├─ ↪ app/themes/index.ts (16) · import
│  │  └─ app/themes/vscode.ts (1) · import
│  │     └─ ↪ app/themes/index.ts (16) · import
│  ├─ ↪ app/themes/index.ts (16) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ ◆ vue (240) · import
├─ app/gen/harness/agent/v1/agent_pb.ts (64) · type ↓
├─ app/lib/library/types.ts (24) · import ↓
├─ app/lib/markdown/links.ts (1) · import
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  └─ modules/ui/utils/providerLogos.ts (3) · import
├─ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ app/stores/links.store.ts (1) · import ↓
└─ modules/ui/components/element/icon/Icon.vue (134) · view
   └─ ↪ modules/ui/utils/icons.ts (30) · import
```

</details>

<details>
<summary>app/gen/harness/agent/v1/agent_pb.ts · 142 edges</summary>

```text
app/gen/harness/agent/v1/agent_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/acp_pb.ts (10) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/terminal_pb.ts (4) · import+type
├─ app/gen/harness/agent/v1/browser_pb.ts (6) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/computer_use_pb.ts (5) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/demo_recording_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/computer_use_pb.ts (5) · import+type
├─ app/gen/harness/agent/v1/device_settings_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/diagnostics_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/doctor_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/files_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/hooks_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/ide_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/import_pb.ts (5) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/import_sources_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/import_pb.ts (5) · import+type
├─ app/gen/harness/agent/v1/inbox_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (5) · import+type
│  └─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (9) · import+type
├─ app/gen/harness/agent/v1/limits_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ app/gen/harness/llm/v1/limits_pb.ts (4) · import+type
│     ├─ ◆ @bufbuild/protobuf (115) · type
│     ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│     └─ ↪ app/gen/harness/llm/v1/providers_pb.ts (9) · import+type
├─ app/gen/harness/agent/v1/localmodels_pb.ts (8) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/managed_policy_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/mcp_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ app/gen/harness/mcp/v1/mcp_pb.ts (6) · import+type
│     ├─ ◆ @bufbuild/protobuf (115) · type
│     ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│     └─ ↪ app/gen/harness/common/v1/scope_pb.ts (8) · import+type
├─ app/gen/harness/agent/v1/pr_create_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/pr_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/preview_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/project_import_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/import_pb.ts (5) · import+type
├─ app/gen/harness/agent/v1/project_runs_pb.ts (5) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/teamwork_pb.ts (4) · import+type
├─ app/gen/harness/agent/v1/real_browser_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/sandbox_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/schedules_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/session_diff_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/session_links_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/shell_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/sidechat_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/llm/v1/content_pb.ts (12) · import+type
├─ app/gen/harness/agent/v1/simulator_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/slash_commands_pb.ts (6) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/speech_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ app/gen/harness/speech/v1/speech_pb.ts (4) · import+type
│     ├─ ◆ @bufbuild/protobuf (115) · type
│     └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/subagents_pb.ts (9) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/teamwork_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/terminal_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/user_tools_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/workflows_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (9) · import+type
├─ app/gen/harness/agent/v1/worktree_setup_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
└─ app/gen/harness/llm/v1/content_pb.ts (12) · import+type
   ├─ ◆ @bufbuild/protobuf (115) · type
   ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
   └─ app/gen/harness/common/v1/object_pb.ts (5) · import+type
      ├─ ◆ @bufbuild/protobuf (115) · type
      └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/lib/library/types.ts · 16 edges</summary>

```text
app/lib/library/types.ts
├─ app/gen/harness/agent/v1/library_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/common/v1/scope_pb.ts (8) · import
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/library/v1/artifacts_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/common/v1/object_pb.ts (5) · import+type
├─ app/gen/harness/library/v1/knowledge_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/common/v1/scope_pb.ts (8) · import+type
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ modules/locales/runtime.ts (354) · import
└─ modules/ui/utils/icons.ts (30) · type
```

</details>

<details>
<summary>app/stores/links.store.ts · 21 edges</summary>

```text
app/stores/links.store.ts
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
├─ ↪ app/lib/library/types.ts (24) · type
├─ ↪ app/lib/session/client.ts (34) · import
├─ ↪ app/stores/connection.store.ts (75) · import
├─ app/stores/library.store.ts (10) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/agent/v1/library_pb.ts (3) · import
│  ├─ app/gen/harness/agent/v1/trackers_pb.ts (6) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  ├─ ↪ app/gen/harness/library/v1/knowledge_connections_pb.ts (3) · import+type
│  │  ├─ ↪ app/gen/harness/library/v1/knowledge_pb.ts (4) · import+type
│  │  ├─ ↪ app/gen/harness/library/v1/projects_pb.ts (4) · import+type
│  │  └─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (6) · import+type
│  ├─ ↪ app/gen/harness/library/v1/artifacts_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/library/v1/knowledge_pb.ts (4) · import
│  ├─ ↪ app/lib/operations.ts (18) · import
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  └─ ◆ pinia (54) · import
├─ ◆ pinia (54) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/prose/ProseImg.vue · 17 edges</summary>

```text
app/components/prose/ProseImg.vue
├─ app/lib/files/preview.ts (5) · import
├─ ↪ app/stores/connection.store.ts (75) · import
├─ app/stores/markdown.store.ts (1) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ app/stores/files.store.ts (8) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  │  ├─ app/lib/files/sessionDiff.ts (8) · type
│  │  │  ├─ ↪ app/gen/harness/agent/v1/session_diff_pb.ts (4) · type
│  │  │  ├─ ↪ app/utils/tools.ts (15) · type
│  │  │  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
│  │  ├─ ↪ app/lib/operations.ts (18) · import
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  └─ ◆ pinia (54) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
└─ ◆ vue (240) · type
```

</details>

<details>
<summary>app/components/prose/ProsePre.vue · 28 edges</summary>

```text
app/components/prose/ProsePre.vue
├─ app/composables/platform/useCopyText.ts (20) · import
│  ├─ ◆ @nuxt/ui (3) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ◆ vue (240) · import
├─ app/lib/error.ts (83) · import
├─ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
│  ├─ ↪ app/gen/harness/agent/v1/computer_use_pb.ts (5) · type
│  ├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (5) · type
│  ├─ app/lib/browser/state.ts (8) · type
│  │  └─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · import+type
│  ├─ app/lib/session/objects.ts (11) · type
│  ├─ app/lib/session/slashCommands.ts (8) · type
│  │  ├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (6) · import
│  │  ├─ app/lib/files/tree.ts (9) · import
│  │  │  └─ ↪ app/lib/files/types.ts (8) · type
│  │  └─ app/lib/menu.ts (15) · type
│  │     └─ ↪ modules/ui/utils/icons.ts (30) · type
│  ├─ app/lib/session/teamwork.ts (4) · type
│  │  └─ ↪ app/gen/harness/agent/v1/teamwork_pb.ts (4) · import
│  └─ modules/rpc/runtime/fields.ts (14) · type
│     └─ ◆ @bufbuild/protobuf (115) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ app/utils/format.ts (22) · auto
├─ app/utils/highlight.ts (9) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/pages/artifacts.vue · 6 edges</summary>

```text
app/pages/artifacts.vue
├─ app/components/artifacts/Page.vue (1) · view ↓
└─ app/components/page/Frame.vue (6) · view
   ├─ ↪ app/components/app/Sidebar.vue (2) · view
   ├─ ↪ app/components/page/Header.vue (4) · view
   ├─ ↪ app/composables/accessibility/useShortcuts.ts (2) · auto
   └─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
```

</details>

<details>
<summary>app/components/artifacts/Page.vue · 35 edges</summary>

```text
app/components/artifacts/Page.vue
├─ app/components/artifacts/Actions.vue (1) · view ↓
├─ app/components/artifacts/Preset.vue (1) · view
│  ├─ ↪ app/lib/library/presets.ts (2) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/browser/Pane.vue (2) · view ↓
├─ app/components/page/Shell.vue (6) · view
├─ app/composables/artifacts/useArtifactCatalog.ts (1) · import
│  ├─ app/composables/artifacts/useArtifactList.ts (2) · import
│  │  ├─ ↪ app/lib/library/types.ts (24) · import
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/library.store.ts (10) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/library/types.ts (24) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/library.store.ts (10) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/navigation/useArtifactOpen.ts (5) · auto
├─ app/composables/navigation/useSearch.ts (3) · auto
├─ ↪ app/composables/panes/usePaneViewport.ts (2) · import
├─ ↪ app/composables/panes/usePanes.ts (26) · auto
├─ app/lib/library/presets.ts (2) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ↪ modules/ui/utils/icons.ts (30) · type
├─ ↪ app/lib/library/types.ts (24) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
├─ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/layout/split-handle/SplitHandle.vue (3) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
└─ ◆ reka-ui (5) · import
```

</details>

<details>
<summary>app/components/artifacts/Actions.vue · 20 edges</summary>

```text
app/components/artifacts/Actions.vue
├─ app/composables/artifacts/useArtifactViewer.ts (2) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/lib/download.ts (4) · import
│  ├─ ↪ app/lib/files/preview.ts (5) · import
│  ├─ ↪ app/lib/library/types.ts (24) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/library.store.ts (10) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/navigation/useArtifactOpen.ts (5) · auto
├─ ↪ app/composables/platform/useCopyText.ts (20) · import
├─ ↪ app/lib/library/types.ts (24) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
└─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
```

</details>

<details>
<summary>app/components/browser/Pane.vue · 66 edges</summary>

```text
app/components/browser/Pane.vue
├─ app/components/browser/PreviewBar.vue (1) · view
│  ├─ app/composables/browser/usePreviewServers.ts (1) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/preview_pb.ts (3) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/stores/browser.store.ts (7) · import
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/gen/harness/agent/v1/preview_pb.ts (3) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ app/composables/browser/useSessionBrowser.ts (1) · import
│  ├─ app/composables/browser/useBrowserStream.ts (1) · import
│  │  ├─ app/composables/browser/useBrowserNavigation.ts (1) · import
│  │  │  ├─ ↪ app/lib/browser/connection.ts (6) · type
│  │  │  ├─ ↪ app/lib/browser/state.ts (8) · type
│  │  │  └─ ◆ vue (240) · import
│  │  ├─ app/composables/browser/useBrowserSurface.ts (1) · import
│  │  │  ├─ app/composables/browser/useBrowserViewport.ts (1) · import
│  │  │  │  ├─ ↪ app/lib/browser/connection.ts (6) · type
│  │  │  │  ├─ ↪ app/lib/browser/state.ts (8) · type
│  │  │  │  ├─ ↪ app/lib/browser/types.ts (4) · type
│  │  │  │  └─ ◆ vue (240) · import
│  │  │  ├─ ↪ app/lib/browser/connection.ts (6) · type
│  │  │  ├─ ↪ app/lib/browser/state.ts (8) · import
│  │  │  └─ ◆ vue (240) · import
│  │  ├─ ↪ app/composables/navigation/useDeepLinks.ts (3) · import
│  │  ├─ ↪ app/composables/panes/usePaneFullscreen.ts (3) · import
│  │  ├─ ↪ app/composables/settings/useAppearance.ts (17) · import
│  │  ├─ ↪ app/lib/browser/connection.ts (6) · type
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/library/artifactAsk.ts (3) · import
│  │  ├─ ↪ app/lib/library/artifactTheme.ts (2) · import
│  │  ├─ ↪ app/stores/browser.store.ts (7) · import
│  │  ├─ ↪ app/stores/library.store.ts (10) · import
│  │  ├─ ↪ app/stores/session.store.ts (95) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · type
│  ├─ ↪ app/lib/browser/types.ts (4) · type
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/browser.store.ts (7) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/panes/usePanes.ts (26) · import
├─ ↪ app/composables/platform/useCopyText.ts (20) · import
├─ ↪ app/lib/browser/state.ts (8) · type
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/mark/Mark.vue (6) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ modules/ui/components/layout/panel/Panel.vue (12) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · import
│  └─ ↪ modules/ui/types.ts (28) · type
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
└─ ↪ modules/ui/types.ts (28) · type
```

</details>

<details>
<summary>app/pages/attempts.vue · 1 edges</summary>

```text
app/pages/attempts.vue
└─ app/components/transcript/Attempts.vue (1) · view ↓
```

</details>

<details>
<summary>app/components/transcript/Attempts.vue · 15 edges</summary>

```text
app/components/transcript/Attempts.vue
├─ app/components/diff/Pane.vue (2) · view ↓
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
├─ ↪ app/lib/error.ts (83) · import
├─ app/lib/session/attempts.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ app/stores/attempts.store.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  └─ ◆ pinia (54) · import
├─ ↪ app/stores/connection.store.ts (75) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
└─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
```

</details>

<details>
<summary>app/components/diff/Pane.vue · 94 edges</summary>

```text
app/components/diff/Pane.vue
├─ app/components/diff/Comparison.vue (1) · view
│  ├─ ↪ app/lib/files/sessionDiff.ts (8) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/files.store.ts (8) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
│  ├─ ◆ virtua/vue (7) · import
│  └─ ◆ vue (240) · import
├─ app/components/diff/FileHeader.vue (1) · view
│  ├─ app/composables/files/useFileCommands.ts (3) · import
│  │  ├─ ↪ app/composables/panes/usePanes.ts (26) · auto
│  │  └─ ↪ modules/platform/desktop.ts (35) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ app/lib/files/diff.ts (4) · import
│  │  ├─ ↪ app/lib/files/sessionDiff.ts (8) · type
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  └─ ↪ app/utils/tools.ts (15) · import
│  ├─ ↪ app/utils/tools.ts (15) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
│  └─ ◆ vue (240) · import
├─ app/components/diff/View.vue (2) · view
│  ├─ app/components/diff/Draft.vue (1) · view
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  │  ├─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
│  │  └─ ◆ vue (240) · import
│  ├─ app/components/diff/Thread.vue (1) · view
│  │  ├─ ↪ app/lib/review.ts (5) · type
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  │  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  │  └─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  ├─ app/composables/review/useDiffComments.ts (1) · import
│  │  ├─ ↪ app/lib/files/patch.ts (2) · type
│  │  ├─ ↪ app/lib/review.ts (5) · type
│  │  ├─ app/utils/diffAnchor.ts (2) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/files/diff.mode.ts (3) · import
│  ├─ app/lib/files/patch.ts (2) · import
│  │  ├─ ↪ app/utils/diffAnchor.ts (2) · type
│  │  └─ ↪ app/utils/tools.ts (15) · type
│  ├─ app/lib/review.ts (5) · type
│  ├─ ↪ app/utils/tools.ts (15) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
├─ ↪ app/composables/panes/useShow.ts (10) · auto
├─ app/composables/review/useDiffReview.ts (1) · import
│  ├─ app/lib/files/threads.ts (1) · import
│  │  ├─ ↪ app/lib/files/diff.ts (4) · import
│  │  ├─ ↪ app/lib/review.ts (5) · type
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  └─ ↪ app/utils/review.ts (3) · import
│  ├─ ↪ app/lib/review.ts (5) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/platform/identity.ts (6) · import
│  └─ ◆ vue (240) · import
├─ app/composables/review/useSessionDiff.ts (1) · import
│  ├─ app/composables/review/useDiffFiles.ts (1) · import
│  │  ├─ ↪ app/lib/files/diff.ts (4) · import
│  │  ├─ ↪ app/lib/files/sessionDiff.ts (8) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/files.store.ts (8) · import
│  │  ├─ ↪ app/utils/tools.ts (15) · type
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/files/diff.ts (4) · import
│  ├─ ↪ app/lib/files/sessionDiff.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/files.store.ts (8) · import
│  └─ ◆ vue (240) · import
├─ app/composables/settings/useViewChoice.ts (2) · import
│  ├─ ↪ app/lib/files/diff.mode.ts (3) · import
│  └─ ◆ vue (240) · import
├─ app/lib/files/diff.mode.ts (3) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
├─ ↪ modules/ui/types.ts (28) · type
└─ ◆ virtua/vue (7) · import
```

</details>

<details>
<summary>app/pages/extensions.vue · 2 edges</summary>

```text
app/pages/extensions.vue
├─ app/components/extensions/Page.vue (1) · view ↓
└─ ↪ app/components/page/Frame.vue (6) · view
```

</details>

<details>
<summary>app/components/extensions/Page.vue · 74 edges</summary>

```text
app/components/extensions/Page.vue
├─ app/components/extensions/Add.vue (1) · view ↓
├─ app/components/extensions/Catalog.vue (1) · view ↓
├─ app/components/extensions/ConnectorTable.vue (1) · view
│  ├─ ↪ app/components/page/RowMenu.vue (4) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/lib/menu.ts (15) · type
│  ├─ ↪ app/stores/extensions.store.ts (19) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/extensions/Detail.vue (1) · view ↓
├─ app/components/extensions/Info.vue (1) · view
│  ├─ ↪ app/stores/extensions.store.ts (19) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ app/components/extensions/ProjectRow.vue (1) · view
│  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/extensions/Toolbar.vue (1) · view
│  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  └─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
├─ app/components/extensions/YoursPlugins.vue (1) · view ↓
├─ app/components/extensions/YoursSkills.vue (1) · view ↓
├─ app/components/page/RowMenu.vue (4) · view
│  ├─ app/composables/navigation/useRowMenuAction.ts (3) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/menu.ts (15) · type
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · type
│  ├─ ↪ app/lib/menu.ts (15) · type
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  └─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
├─ ↪ app/components/page/Shell.vue (6) · view
├─ app/composables/extensions/useExtensionCatalog.ts (1) · import ↓
├─ app/composables/extensions/useExtensionFolder.ts (3) · import
│  ├─ app/composables/platform/useFolderPicker.ts (6) · import
│  │  ├─ ↪ modules/platform/desktop.ts (35) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/menu.ts (15) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
├─ ↪ app/lib/error.ts (83) · import
├─ app/lib/extensions/types.ts (23) · type ↓
├─ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (6) · import
│  ├─ app/gen/harness/skills/v1/search_pb.ts (3) · type
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/lib/extensions/types.ts (23) · import
│  ├─ ↪ app/lib/plugins/types.ts (14) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ ↪ app/stores/connection.store.ts (75) · import
├─ app/stores/extensions.store.ts (19) · auto ↓
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ ◆ pinia (54) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/extensions/Add.vue · 32 edges</summary>

```text
app/components/extensions/Add.vue
├─ app/components/extensions/McpForm.vue (2) · view
│  ├─ app/composables/extensions/useConnectorForm.ts (1) · import
│  │  ├─ app/composables/extensions/useConnectorChanges.ts (2) · import
│  │  │  ├─ ↪ app/composables/connections/useConnectionActions.ts (7) · import
│  │  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  │  └─ ◆ vue (240) · import
│  │  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  │  ├─ ↪ app/lib/mcp/types.ts (9) · import
│  │  ├─ ↪ app/stores/extensions.store.ts (19) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  ├─ ↪ app/lib/mcp/types.ts (9) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (18) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · view
├─ app/components/extensions/Sheet.vue (2) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
├─ ↪ app/lib/extensions/types.ts (23) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ ↪ app/stores/extensions.store.ts (19) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
└─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
```

</details>

<details>
<summary>app/components/extensions/Catalog.vue · 14 edges</summary>

```text
app/components/extensions/Catalog.vue
├─ app/components/extensions/Tile.vue (1) · view
│  ├─ ↪ app/lib/extensions/types.ts (23) · import
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/lib/plugins/types.ts (14) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (20) · view
│  └─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ app/lib/extensions/types.ts (23) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ ↪ app/stores/extensions.store.ts (19) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
└─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
```

</details>

<details>
<summary>app/components/extensions/Detail.vue · 76 edges</summary>

```text
app/components/extensions/Detail.vue
├─ app/components/extensions/Audits.vue (1) · view
│  ├─ ↪ app/gen/harness/skills/v1/search_pb.ts (3) · type
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ app/components/extensions/Contents.vue (1) · view
│  ├─ ↪ app/components/extensions/Facts.vue (2) · import
│  ├─ app/composables/extensions/useExtensionFacts.ts (3) · type
│  │  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  │  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  │  ├─ ↪ app/lib/session/slashCommands.ts (8) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/plugins/types.ts (14) · import
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ app/components/extensions/Facts.vue (2) · import
│  ├─ ↪ app/composables/extensions/useExtensionFacts.ts (3) · type
│  └─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ app/components/extensions/McpForm.vue (2) · view
├─ app/components/extensions/McpServer.vue (1) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ app/composables/extensions/useConnectorServer.ts (1) · import
│  │  ├─ ↪ app/composables/extensions/useConnectorChanges.ts (2) · import
│  │  ├─ app/composables/extensions/useConnectorSignIn.ts (1) · import
│  │  │  ├─ ↪ app/composables/connections/useConnectionActions.ts (7) · import
│  │  │  ├─ ↪ app/lib/mcp/types.ts (9) · import
│  │  │  ├─ ↪ app/lib/poll.ts (3) · import
│  │  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  │  ├─ ↪ app/stores/extensions.store.ts (19) · import
│  │  │  ├─ ↪ modules/platform/desktop.ts (35) · import
│  │  │  └─ ◆ vue (240) · import
│  │  ├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (6) · import
│  │  ├─ ↪ app/lib/mcp/types.ts (9) · import
│  │  ├─ ↪ app/stores/extensions.store.ts (19) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/mcp/types.ts (9) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ app/components/extensions/Section.vue (1) · import
├─ ↪ app/components/extensions/Sheet.vue (2) · view
├─ app/composables/extensions/useExtensionSheet.ts (1) · import
│  ├─ app/composables/extensions/useExtensionDetail.ts (2) · import
│  │  ├─ ↪ app/composables/extensions/useExtensionFacts.ts (3) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  │  ├─ ↪ app/lib/mcp/types.ts (9) · import
│  │  ├─ ↪ app/lib/plugins/types.ts (14) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/extensions.store.ts (19) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/extensions/usePluginActions.ts (2) · import
│  ├─ ↪ app/composables/extensions/useSkillActions.ts (2) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/extensions/commands.ts (5) · type
│  ├─ ↪ app/lib/extensions/types.ts (23) · import
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/lib/plugins/types.ts (14) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/extensions.store.ts (19) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/extensions/types.ts (23) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ app/lib/plugins/types.ts (14) · import
│  ├─ ↪ app/gen/harness/agent/v1/plugins_pb.ts (4) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
└─ modules/ui/components/layout/card/Card.vue (9) · view
   ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
   └─ ↪ modules/ui/utils/icons.ts (30) · type
```

</details>

<details>
<summary>app/components/extensions/YoursPlugins.vue · 28 edges</summary>

```text
app/components/extensions/YoursPlugins.vue
├─ app/components/extensions/Group.vue (2) · view
├─ app/components/extensions/Row.vue (2) · view
│  ├─ ↪ app/components/page/RowMenu.vue (4) · view
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/lib/menu.ts (15) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/utils/icons.ts (30) · type
├─ app/composables/extensions/usePluginActions.ts (2) · import
│  ├─ ↪ app/composables/extensions/useExtensionFolder.ts (3) · import
│  ├─ app/composables/extensions/useExtensionRemoval.ts (2) · import
│  │  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  │  ├─ ↪ app/stores/extensions.store.ts (19) · import
│  │  └─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ app/composables/extensions/usePluginPane.ts (4) · auto
│  ├─ ↪ app/lib/extensions/commands.ts (5) · import
│  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/lib/plugins/types.ts (14) · import
│  ├─ ↪ app/stores/extensions.store.ts (19) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ app/lib/extensions/commands.ts (5) · import
│  ├─ ↪ app/lib/menu.ts (15) · type
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ ↪ app/lib/extensions/types.ts (23) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ ↪ app/lib/menu.ts (15) · type
└─ ↪ modules/locales/runtime.ts (354) · auto
```

</details>

<details>
<summary>app/components/extensions/YoursSkills.vue · 17 edges</summary>

```text
app/components/extensions/YoursSkills.vue
├─ ↪ app/components/extensions/Group.vue (2) · view
├─ ↪ app/components/extensions/Row.vue (2) · view
├─ app/composables/extensions/useSkillActions.ts (2) · import
│  ├─ ◆ @bufbuild/protobuf (115) · import
│  ├─ ↪ app/composables/extensions/useExtensionDetail.ts (2) · type
│  ├─ ↪ app/composables/extensions/useExtensionFolder.ts (3) · import
│  ├─ ↪ app/composables/extensions/useExtensionRemoval.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/extensions_pb.ts (3) · import
│  ├─ ↪ app/lib/extensions/commands.ts (5) · import
│  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  ├─ ↪ app/stores/extensions.store.ts (19) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ ↪ app/lib/extensions/commands.ts (5) · import
├─ ↪ app/lib/extensions/types.ts (23) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ ↪ app/lib/menu.ts (15) · type
└─ ↪ modules/locales/runtime.ts (354) · auto
```

</details>

<details>
<summary>app/composables/extensions/useExtensionCatalog.ts · 11 edges</summary>

```text
app/composables/extensions/useExtensionCatalog.ts
├─ app/composables/extensions/useExtensionFilters.ts (1) · import
│  ├─ ↪ app/lib/extensions/types.ts (23) · import
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/stores/extensions.store.ts (19) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/lib/extensions/types.ts (23) · type
├─ ↪ app/stores/connection.store.ts (75) · import
├─ ↪ app/stores/extensions.store.ts (19) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/lib/extensions/types.ts · 10 edges</summary>

```text
app/lib/extensions/types.ts
├─ app/gen/harness/agent/v1/extensions_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/mcp_pb.ts (3) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/plugins_pb.ts (4) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (6) · import+type
│  ├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (6) · import+type
│  └─ ↪ app/gen/harness/skills/v1/search_pb.ts (3) · import+type
├─ ↪ app/lib/plugins/types.ts (14) · type
└─ ↪ modules/rpc/runtime/fields.ts (14) · type
```

</details>

<details>
<summary>app/stores/extensions.store.ts · 37 edges</summary>

```text
app/stores/extensions.store.ts
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
├─ ↪ app/gen/harness/agent/v1/extensions_pb.ts (3) · import
├─ app/gen/harness/agent/v1/plugins_pb.ts (4) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (6) · import
├─ ↪ app/lib/error.ts (83) · import
├─ app/lib/extensions/discovery.ts (1) · import
│  ├─ ↪ app/lib/extensions/types.ts (23) · type
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/extensions/types.ts (23) · import
├─ app/lib/mcp/types.ts (9) · type
│  ├─ ◆ @bufbuild/protobuf (115) · import
│  ├─ ↪ app/gen/harness/agent/v1/mcp_pb.ts (3) · import+type
│  ├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (6) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
├─ ↪ app/lib/operations.ts (18) · import
├─ app/lib/plugins/connect.ts (2) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/plugins_pb.ts (4) · import
│  ├─ ↪ app/lib/plugins/types.ts (14) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ ↪ app/lib/session/client.ts (34) · import
├─ app/stores/environment.store.ts (9) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ app/lib/environment/fields.ts (1) · import
│  │  ├─ ◆ @connectrpc/connect (30) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  │  └─ ↪ app/lib/environment/types.ts (5) · import
│  ├─ app/lib/environment/types.ts (5) · type
│  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
│  │  └─ ↪ modules/rpc/runtime/fields.ts (14) · type
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  └─ ◆ pinia (54) · import
├─ ◆ pinia (54) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/pages/inbox.vue · 40 edges</summary>

```text
app/pages/inbox.vue
├─ app/components/inbox/Page.vue (1) · view
│  ├─ ↪ app/components/page/Shell.vue (6) · view
│  ├─ app/composables/inbox/useInboxActions.ts (1) · import
│  │  ├─ app/composables/connections/useConnectionActions.ts (7) · import
│  │  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  │  └─ ◆ vue (240) · import
│  │  ├─ ↪ app/lib/inbox/types.ts (7) · import
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/inbox.store.ts (2) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ app/composables/session/useSessionNavigation.ts (7) · import
│  │  ├─ ↪ app/stores/session.store.ts (95) · auto
│  │  └─ ◆ vue (240) · import
│  ├─ app/lib/inbox/types.ts (7) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · type
│  │  ├─ ↪ app/gen/harness/agent/v1/inbox_pb.ts (3) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (5) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (9) · import
│  │  └─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ app/stores/inbox.store.ts (2) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ app/lib/inbox/subscription.ts (1) · import
│  │  │  ├─ ↪ app/lib/inbox/types.ts (7) · type
│  │  │  └─ app/lib/poll.ts (3) · import
│  │  ├─ ↪ app/lib/inbox/types.ts (7) · import
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  ├─ ↪ app/lib/session/requests.ts (2) · import
│  │  ├─ ◆ pinia (54) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
│  ├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
│  ├─ ◆ pinia (54) · import
│  └─ ◆ virtua/vue (7) · import
└─ ↪ app/components/page/Frame.vue (6) · view
```

</details>

<details>
<summary>app/pages/index.vue · 67 edges</summary>

```text
app/pages/index.vue
├─ app/components/app/Sidebar.vue (2) · view ↓
├─ app/components/composer/Frame.vue (1) · view ↓
├─ app/components/page/Header.vue (4) · view
│  ├─ ↪ app/components/app/Build.vue (3) · view
│  ├─ app/composables/navigation/useSidebarControls.ts (2) · import
│  │  ├─ ↪ modules/platform/desktop.ts (35) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ app/components/pane/Host.vue (2) · view ↓
├─ app/components/pane/Layout.vue (1) · view
│  ├─ ↪ app/components/pane/Host.vue (2) · view
│  ├─ ↪ app/lib/panes/layout.ts (5) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ modules/ui/components/layout/split-handle/SplitHandle.vue (3) · view
│  └─ ◆ reka-ui (5) · import
├─ app/components/remote/Notice.vue (1) · view
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/session/Create.vue (1) · view ↓
├─ app/components/session/Header.vue (1) · view ↓
├─ app/components/transcript/Frame.vue (1) · view ↓
├─ app/composables/accessibility/useShortcuts.ts (2) · auto
│  ├─ ↪ app/composables/panes/usePanes.ts (26) · auto
│  ├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
│  ├─ ↪ app/lib/a11y/keyboard.ts (2) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/stores/styles.store.ts (8) · auto
│  └─ ◆ vue (240) · import
├─ app/composables/composer/useSlashCommands.ts (5) · auto
│  ├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (6) · import
│  ├─ ↪ app/lib/session/slashCommands.ts (8) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/extensions.store.ts (19) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  └─ ↪ app/utils/composer.ts (29) · type
├─ app/composables/panes/usePaneLayout.ts (2) · import ↓
├─ app/composables/panes/usePaneViewport.ts (2) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ ◆ vue (240) · import
├─ app/composables/panes/useShow.ts (10) · auto
│  ├─ ↪ app/composables/panes/usePanes.ts (26) · auto
│  ├─ ↪ app/lib/session/shown.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ app/utils/show.ts (3) · import
│  │  ├─ ↪ app/lib/panes/registry.ts (11) · type
│  │  └─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/platform/ide.ts (5) · import
├─ app/composables/settings/useSettingsRead.ts (9) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  └─ ◆ vue (240) · import
├─ app/lib/panes/layout.ts (5) · import
│  └─ ↪ app/lib/panes/registry.ts (11) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ app/stores/styles.store.ts (8) · auto ↓
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/utils/icons.ts (30) · type
├─ modules/ui/components/layout/split-handle/SplitHandle.vue (3) · view
│  └─ ◆ reka-ui (5) · import
└─ ◆ reka-ui (5) · import
```

</details>

<details>
<summary>app/components/app/Sidebar.vue · 56 edges</summary>

```text
app/components/app/Sidebar.vue
├─ app/components/account/Menu.vue (1) · view ↓
├─ app/components/account/Server.vue (1) · view
│  ├─ ↪ app/composables/account/useAccountSession.ts (5) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/data/avatar/Avatar.vue (3) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
│  └─ ◆ vue (240) · import
├─ ↪ app/components/app/Brand.vue (4) · view
├─ app/components/app/Build.vue (3) · view
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ app/components/issues/ProjectForm.vue (2) · view ↓
├─ app/components/session/GroupMenu.vue (1) · view ↓
├─ app/components/session/Menu.vue (1) · view ↓
├─ app/composables/navigation/useSidebarActions.ts (1) · import ↓
├─ ↪ app/composables/platform/useAppUpdate.ts (4) · auto
├─ app/composables/session/useSidebarSections.ts (1) · import
│  ├─ app/composables/session/useSidebarOrder.ts (1) · import
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  └─ ◆ vue (240) · import
│  ├─ app/composables/settings/usePinnedKeys.ts (2) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/settings/useViewChoice.ts (2) · import
│  ├─ ↪ app/lib/session/tree.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ◆ vue (240) · import
├─ app/lib/session/statusMark.ts (1) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ app/lib/session/tree.ts (3) · type
│  ├─ ↪ app/lib/issues/folder.ts (3) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ app/utils/format.ts (22) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/mark/Mark.vue (6) · view
├─ ↪ modules/ui/components/brand/wordmark/Wordmark.vue (6) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
├─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
├─ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
│  └─ ↪ modules/ui/utils/icons.ts (30) · type
├─ modules/ui/components/overlay/menu/Menu.vue (25) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  ├─ ↪ modules/ui/utils/navigation.ts (5) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
└─ ↪ modules/ui/utils/icons.ts (30) · type
```

</details>

<details>
<summary>app/components/account/Menu.vue · 19 edges</summary>

```text
app/components/account/Menu.vue
├─ ↪ app/composables/account/useAccountSession.ts (5) · import
├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · import
├─ app/lib/account/avatar.ts (3) · import
│  ├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (13) · type
│  └─ ↪ app/lib/session/objects.ts (11) · import
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/stores/account.store.ts (8) · auto
├─ ↪ app/stores/connection.store.ts (75) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ modules/ui/components/data/avatar/Avatar.vue (3) · view
│  └─ ↪ modules/ui/utils/avatarColor.ts (3) · import
├─ modules/ui/components/data/group-chip/GroupChip.vue (2) · view
│  └─ ↪ modules/ui/utils/avatarColor.ts (3) · import
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
└─ ◆ pinia (54) · import
```

</details>

<details>
<summary>app/components/issues/ProjectForm.vue · 33 edges</summary>

```text
app/components/issues/ProjectForm.vue
├─ app/components/issues/Editor.vue (2) · view
│  ├─ ↪ app/components/settings/provider/Remove.vue (22) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ app/components/issues/SourceFolders.vue (1) · view
│  ├─ ↪ app/components/environment/DirectoryPicker.vue (6) · view
│  ├─ ↪ app/composables/platform/useFolderPicker.ts (6) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ app/composables/issues/useProjectFolders.ts (1) · import
│  ├─ ↪ app/stores/issues.store.ts (12) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ app/composables/issues/useTrackerChoices.ts (3) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ app/stores/trackers.store.ts (6) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/issues/types.ts (27) · import
├─ ↪ app/lib/library/types.ts (24) · import
├─ ↪ app/stores/issues.store.ts (12) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
└─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
```

</details>

<details>
<summary>app/components/session/GroupMenu.vue · 14 edges</summary>

```text
app/components/session/GroupMenu.vue
├─ app/components/session/RowMenu.vue (2) · view
│  ├─ ↪ app/composables/session/useSidebarMenu.ts (3) · import
│  ├─ app/composables/settings/useActionConfirmation.ts (6) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
│  └─ ◆ vue (240) · import
├─ app/lib/issues/folder.ts (3) · import
│  └─ ↪ app/lib/issues/types.ts (27) · type
├─ ↪ app/lib/issues/types.ts (27) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
```

</details>

<details>
<summary>app/components/session/Menu.vue · 19 edges</summary>

```text
app/components/session/Menu.vue
├─ ↪ app/components/session/RowMenu.vue (2) · view
├─ app/composables/session/useSidebarMenu.ts (3) · import
│  ├─ ↪ app/composables/navigation/useRowMenuAction.ts (3) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
│  ├─ ↪ app/lib/download.ts (4) · import
│  ├─ ↪ app/lib/library/types.ts (24) · import
│  ├─ ↪ app/lib/menu.ts (15) · type
│  ├─ ↪ app/lib/session/recovery.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/library.store.ts (10) · auto
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
```

</details>

<details>
<summary>app/composables/navigation/useSidebarActions.ts · 16 edges</summary>

```text
app/composables/navigation/useSidebarActions.ts
├─ app/composables/issues/useFolderProjects.ts (1) · import
│  ├─ ↪ app/lib/issues/folder.ts (3) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · type
│  ├─ ↪ app/stores/issues.store.ts (12) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/navigation/useSearch.ts (3) · auto
├─ ↪ app/composables/navigation/useSidebarControls.ts (2) · import
├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/lib/issues/types.ts (27) · type
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/connection.store.ts (75) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/composer/Frame.vue · 63 edges</summary>

```text
app/components/composer/Frame.vue
├─ app/components/composer/Box.vue (2) · view ↓
├─ app/components/composer/Computer.vue (1) · view ↓
├─ app/components/composer/Footer.vue (1) · type+view ↓
├─ app/components/composer/Recording.vue (1) · view ↓
├─ app/components/limits/Banner.vue (1) · view
│  ├─ ↪ app/lib/limits/format.ts (4) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/session/Delegate.vue (1) · view
│  ├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (5) · import
│  ├─ ↪ app/gen/harness/agent/v1/teamwork_pb.ts (4) · import
│  ├─ ↪ app/lib/inbox/types.ts (7) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/session/Goal.vue (1) · view
│  ├─ ↪ app/lib/session/attempts.ts (2) · import
│  ├─ ↪ app/lib/session/teamwork.ts (4) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ app/composables/composer/useComposerDraft.ts (2) · import
│  ├─ ↪ app/utils/composer.ts (29) · type
│  └─ ◆ vue (240) · import
├─ app/composables/composer/useComposerInput.ts (2) · import
│  ├─ app/composables/composer/useQuoteRequests.ts (3) · auto+import
│  │  └─ ↪ app/composables/panes/usePanes.ts (26) · auto
│  ├─ ↪ app/utils/composer.ts (29) · type
│  └─ ◆ vue (240) · import
├─ app/composables/composer/useComposerSubmission.ts (1) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/composer/useSlashCommands.ts (5) · auto
├─ ↪ app/lib/error.ts (83) · import
├─ app/lib/session/context.ts (6) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/lib/session/catalog.ts (8) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ app/lib/session/turnState.ts (8) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ app/utils/composer.ts (29) · auto+type
│  ├─ ↪ app/lib/menu.ts (15) · type
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ modules/ui/types.ts (28) · type
│  └─ modules/ui/utils/levels.ts (3) · import
│     └─ ↪ modules/ui/types.ts (28) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/composer/Box.vue · 69 edges</summary>

```text
app/components/composer/Box.vue
├─ app/components/artifacts/Context.vue (2) · view
│  ├─ ↪ app/lib/library/artifactContext.ts (3) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/composer/AttachmentPreview.vue (1) · view
│  ├─ app/components/composer/AnnotationToolbar.vue (1) · type+view
│  │  ├─ app/components/composer/AnnotateGlyph.vue (1) · view
│  │  │  └─ ↪ app/lib/session/annotate.ts (3) · type
│  │  ├─ app/lib/session/annotate.ts (3) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  │  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  │  └─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
│  ├─ app/composables/composer/useAttachmentEditor.ts (1) · import
│  │  ├─ ↪ app/lib/files/preview.ts (5) · import
│  │  ├─ ↪ app/lib/session/annotate.ts (3) · import
│  │  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ app/components/composer/AttachmentThumb.vue (1) · view
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/utils/composer.ts (29) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/utils/icons.ts (30) · type
├─ app/components/composer/Menus.vue (1) · view
│  ├─ ↪ app/utils/composer.ts (29) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/option/Option.vue (2) · view
│  └─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
├─ ↪ app/components/environment/DirectoryPicker.vue (6) · view
├─ app/composables/composer/useComposerDictation.ts (1) · import
│  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  ├─ app/composables/speech/useDictation.ts (1) · auto
│  │  ├─ ↪ app/lib/speech/types.ts (10) · import
│  │  ├─ ↪ app/stores/speech.store.ts (5) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ◆ vue (240) · import
├─ app/composables/composer/useComposerField.ts (1) · import
│  ├─ app/composables/composer/useComposerAttachments.ts (1) · import
│  │  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  │  ├─ ↪ app/utils/composer.ts (29) · import
│  │  └─ ◆ vue (240) · import
│  ├─ app/composables/composer/useComposerSuggestions.ts (1) · import
│  │  ├─ ↪ app/lib/session/slashCommands.ts (8) · import
│  │  ├─ ↪ app/utils/composer.ts (29) · type
│  │  ├─ ↪ modules/ui/utils/navigation.ts (5) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/utils/composer.ts (29) · type
│  └─ ◆ vue (240) · import
├─ app/composables/composer/useFolderMention.ts (1) · import
│  ├─ ↪ app/composables/platform/useFolderPicker.ts (6) · import
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ◆ vue (240) · type
├─ app/lib/library/artifactContext.ts (3) · import
├─ ↪ app/utils/composer.ts (29) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/composer/Computer.vue · 11 edges</summary>

```text
app/components/composer/Computer.vue
├─ ↪ app/lib/session/types.ts (155) · type
├─ app/stores/device.store.ts (12) · auto
│  ├─ ↪ app/lib/operations.ts (18) · import
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  ├─ ↪ app/stores/environment.store.ts (9) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/composer/Footer.vue · 52 edges</summary>

```text
app/components/composer/Footer.vue
├─ app/components/composer/PluginStatusItems.vue (1) · view
│  ├─ ↪ app/composables/extensions/usePluginPane.ts (4) · auto
│  ├─ ↪ app/lib/plugins/types.ts (14) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/extensions.store.ts (19) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ app/components/composer/SessionControls.vue (2) · view
├─ app/components/context/Breakdown.vue (2) · view
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/context.ts (6) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/limits/Block.vue (1) · view
│  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  ├─ ↪ app/composables/settings/useProviderLimits.ts (2) · import
│  ├─ ↪ app/lib/limits/format.ts (4) · import
│  ├─ ↪ app/lib/limits/types.ts (5) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ app/composables/settings/useProviderLimits.ts (2) · import
│  ├─ ↪ app/lib/limits/types.ts (5) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ app/stores/limits.store.ts (2) · import
│  │  ├─ ↪ app/lib/operations.ts (18) · import
│  │  ├─ ↪ app/lib/session/client.ts (34) · import
│  │  └─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ app/lib/acp/modelChoices.ts (4) · import
│  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
│  ├─ ↪ app/lib/session/catalog.ts (8) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ app/lib/limits/format.ts (4) · import
├─ ↪ app/lib/session/context.ts (6) · import
├─ app/lib/session/recovery.ts (3) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/recovery.store.ts (8) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  └─ ↪ modules/locales/runtime.ts (354) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ app/utils/composer.ts (29) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
```

</details>

<details>
<summary>app/components/composer/Recording.vue · 13 edges</summary>

```text
app/components/composer/Recording.vue
├─ app/composables/composer/useDemoRecordingPicker.ts (2) · auto
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/lib/session/computer.ts (6) · import
├─ ↪ app/lib/session/demo.ts (2) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/device.store.ts (12) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/rpc/runtime/types.ts (31) · type
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
├─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
└─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
```

</details>

<details>
<summary>app/components/pane/Host.vue · 18 edges</summary>

```text
app/components/pane/Host.vue
├─ ↪ app/components/page/Header.vue (4) · view
├─ app/composables/extensions/usePluginPane.ts (4) · auto
│  ├─ ↪ app/composables/panes/usePanes.ts (26) · auto
│  ├─ ↪ app/lib/plugins/types.ts (14) · type
│  ├─ ↪ app/stores/extensions.store.ts (19) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  └─ ↪ modules/ui/utils/icons.ts (30) · import
├─ app/composables/panes/usePaneFullscreen.ts (3) · auto
│  └─ ↪ app/lib/panes/registry.ts (11) · type
├─ ↪ app/composables/panes/usePaneLayout.ts (2) · auto
├─ ↪ app/composables/panes/usePanes.ts (26) · auto
├─ app/lib/a11y/keyboard.ts (2) · import
├─ app/lib/panes/registry.ts (11) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ↪ modules/ui/utils/icons.ts (30) · type
├─ app/lib/panes/views.ts (1) · import ↓
├─ ↪ app/lib/session/types.ts (155) · type
└─ modules/ui/types.ts (28) · type
```

</details>

<details>
<summary>app/lib/panes/views.ts · 22 edges</summary>

```text
app/lib/panes/views.ts
├─ app/components/agents/Pane.vue (1) · lazy ↓
├─ app/components/artifacts/Pane.vue (1) · lazy ↓
├─ ↪ app/components/browser/Pane.vue (2) · lazy
├─ app/components/details/Pane.vue (1) · lazy ↓
├─ ↪ app/components/diff/Pane.vue (2) · lazy
├─ app/components/files/Pane.vue (1) · lazy ↓
├─ app/components/files/Sent.vue (1) · lazy ↓
├─ app/components/plugin/Pane.vue (1) · lazy ↓
├─ app/components/sideChat/Pane.vue (1) · lazy ↓
├─ app/components/simulator/Pane.vue (1) · lazy ↓
├─ app/components/tasks/Pane.vue (1) · lazy ↓
├─ app/components/terminal/Pane.vue (1) · lazy ↓
├─ app/components/visual/Pane.vue (1) · lazy
│  ├─ ↪ app/composables/panes/useVisualFrame.ts (2) · import
│  ├─ ↪ app/composables/panes/useVisualPane.ts (3) · auto
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
│  ├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
│  └─ ↪ modules/ui/types.ts (28) · type
├─ ↪ app/lib/panes/registry.ts (11) · type
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/agents/Pane.vue · 30 edges</summary>

```text
app/components/agents/Pane.vue
├─ app/components/agents/History.vue (1) · import
│  ├─ app/components/agents/Transcript.vue (1) · view
│  │  ├─ ↪ app/components/markdown/Block.vue (11) · view
│  │  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (9) · import
│  │  └─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (9) · type
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/tasks.store.ts (6) · auto
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ app/lib/panes/activity.ts (2) · import
├─ app/lib/session/activity.ts (4) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/tasks.store.ts (6) · auto
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ modules/ui/components/data/activity-panel/ActivityPanel.vue (2) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
│  ├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
│  ├─ ↪ modules/ui/types.ts (28) · type
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  └─ ◆ vue (240) · import
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/types.ts (28) · type
└─ ↪ modules/ui/utils/icons.ts (30) · type
```

</details>

<details>
<summary>app/components/artifacts/Pane.vue · 10 edges</summary>

```text
app/components/artifacts/Pane.vue
├─ ↪ app/composables/artifacts/useArtifactList.ts (2) · import
├─ ↪ app/composables/navigation/useArtifactOpen.ts (5) · auto
├─ ↪ app/lib/library/types.ts (24) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/connection.store.ts (75) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
└─ ↪ modules/ui/types.ts (28) · type
```

</details>

<details>
<summary>app/components/details/Pane.vue · 88 edges</summary>

```text
app/components/details/Pane.vue
├─ app/components/details/Context.vue (1) · view
│  ├─ ↪ app/components/context/Breakdown.vue (2) · view
│  ├─ ↪ app/components/details/Section.vue (2) · view
│  ├─ ↪ app/lib/session/context.ts (6) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/details/Section.vue (2) · view
├─ app/components/diff/PullRequest.vue (1) · view
│  ├─ app/composables/review/usePullRequest.ts (1) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/stores/session.store.ts (95) · import
│  │  ├─ ↪ app/stores/vcs.store.ts (6) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  │  ├─ ↪ modules/platform/desktop.ts (35) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ ↪ app/components/environment/DirectoryPicker.vue (6) · view
├─ ↪ app/components/environment/FolderMenu.vue (2) · view
├─ app/components/environment/Modal.vue (1) · view
│  ├─ ↪ app/components/environment/DirectoryPicker.vue (6) · view
│  ├─ app/composables/environment/useEnvironmentForm.ts (1) · import
│  │  ├─ ↪ app/composables/platform/useFolderPicker.ts (6) · import
│  │  ├─ app/lib/environment/dotenv.ts (1) · import
│  │  │  └─ ↪ app/lib/environment/types.ts (5) · type
│  │  ├─ ↪ app/lib/environment/types.ts (5) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/environment.store.ts (9) · import
│  │  ├─ ↪ app/utils/format.ts (22) · import
│  │  ├─ ↪ modules/ui/types.ts (28) · type
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ ↪ app/components/page/RowMenu.vue (4) · view
├─ ↪ app/composables/panes/usePanes.ts (26) · auto
├─ ↪ app/composables/panes/useShow.ts (10) · auto
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ app/composables/session/useSessionDetails.ts (1) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ app/lib/session/details.ts (1) · import
│  │  ├─ ↪ app/lib/session/activity.ts (4) · import
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/utils/format.ts (22) · import
│  │  ├─ ↪ app/utils/tools.ts (15) · import
│  │  └─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/stores/vcs.store.ts (6) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ app/composables/session/useSessionMenus.ts (1) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ ↪ app/composables/session/useSessionDestinations.ts (2) · import
│  ├─ ↪ app/composables/session/useWorkingFolder.ts (2) · import
│  ├─ ↪ app/composables/terminal/useTerminalRequests.ts (4) · import
│  ├─ ↪ app/lib/menu.ts (15) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/utils/format.ts (22) · auto+import
├─ app/utils/pr.ts (1) · auto
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
└─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
```

</details>

<details>
<summary>app/components/files/Pane.vue · 85 edges</summary>

```text
app/components/files/Pane.vue
├─ ↪ app/components/environment/DirectoryPicker.vue (6) · view
├─ app/components/files/FileTree.vue (1) · view
│  ├─ ↪ app/lib/files/tree.ts (9) · import+type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  └─ ◆ virtua/vue (7) · import
├─ app/components/files/FileViewer.vue (1) · view
│  ├─ ↪ app/components/markdown/Block.vue (11) · view
│  ├─ ↪ app/lib/files/preview.ts (5) · import
│  ├─ ↪ app/lib/files/tree.ts (9) · import
│  ├─ ↪ app/lib/files/types.ts (8) · import+type
│  ├─ ↪ app/utils/highlight.ts (9) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
│  └─ ◆ virtua/vue (7) · import
├─ app/composables/files/useFileActions.ts (1) · import
│  ├─ ↪ app/composables/files/useFileCommands.ts (3) · import
│  ├─ ↪ app/composables/files/useFileWorkspace.ts (3) · type
│  ├─ ↪ app/composables/navigation/useRowMenuAction.ts (3) · import
│  ├─ ↪ app/composables/panes/useShow.ts (10) · type
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ ↪ app/composables/terminal/useTerminalRequests.ts (4) · import
│  ├─ ↪ app/lib/files/tree.ts (9) · import
│  ├─ ↪ app/lib/menu.ts (15) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ◆ vue (240) · import
├─ app/composables/files/useFileNavigation.ts (1) · import
│  ├─ ↪ app/composables/files/useFileWorkspace.ts (3) · type
│  ├─ ↪ app/composables/panes/useShow.ts (10) · type
│  ├─ ↪ app/lib/files/tree.ts (9) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ◆ vue (240) · import
├─ app/composables/files/useFileWorkspace.ts (3) · import
│  ├─ app/composables/files/useFileFilter.ts (1) · import
│  │  ├─ ↪ app/lib/files/tree.ts (9) · import
│  │  ├─ ↪ app/lib/files/types.ts (8) · type
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/files.store.ts (8) · import
│  │  └─ ◆ vue (240) · import
│  ├─ app/composables/files/useFileReads.ts (2) · import
│  │  ├─ ↪ app/lib/sharedRead.ts (9) · import
│  │  └─ ◆ vue (240) · import
│  ├─ app/composables/files/useFileTabs.ts (1) · import
│  │  ├─ ↪ app/composables/files/useFileReads.ts (2) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/files/tree.ts (9) · import
│  │  ├─ ↪ app/lib/files/types.ts (8) · type
│  │  ├─ ↪ app/stores/files.store.ts (8) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/files/tree.ts (9) · import
│  ├─ ↪ app/lib/files/types.ts (8) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/sharedRead.ts (9) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/files.store.ts (8) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/panes/useShow.ts (10) · auto
├─ app/composables/session/useWorkingFolder.ts (2) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/environment.store.ts (9) · import
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/files/tree.ts (9) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
├─ ↪ modules/ui/types.ts (28) · type
└─ ◆ virtua/vue (7) · import
```

</details>

<details>
<summary>app/components/files/Sent.vue · 17 edges</summary>

```text
app/components/files/Sent.vue
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ app/composables/files/useSentFilePreview.ts (1) · import
│  ├─ ↪ app/composables/files/useSentFiles.ts (2) · auto+import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/files/preview.ts (5) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/session/userTools.ts (6) · type
│  ├─ ↪ app/lib/visual.ts (5) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/platform/identity.ts (6) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
└─ ↪ modules/ui/types.ts (28) · type
```

</details>

<details>
<summary>app/components/plugin/Pane.vue · 20 edges</summary>

```text
app/components/plugin/Pane.vue
├─ app/composables/extensions/usePluginFrame.ts (1) · import
│  ├─ ↪ app/composables/extensions/usePluginPane.ts (4) · auto
│  ├─ app/composables/extensions/usePluginPrompts.ts (1) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/files/useFileCommands.ts (3) · import
│  ├─ ↪ app/composables/settings/useAppearance.ts (17) · auto
│  ├─ ↪ app/lib/plugins/types.ts (14) · type
│  ├─ ↪ app/lib/plugins/ui.ts (2) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/visual.ts (5) · import
│  ├─ ↪ app/stores/extensions.store.ts (19) · auto
│  ├─ ↪ modules/platform/identity.ts (6) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/plugins/types.ts (14) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
└─ ↪ modules/ui/types.ts (28) · type
```

</details>

<details>
<summary>app/components/sideChat/Pane.vue · 35 edges</summary>

```text
app/components/sideChat/Pane.vue
├─ ↪ app/components/composer/Effort.vue (2) · view
├─ ↪ app/components/composer/Models.vue (3) · view
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ ↪ app/composables/platform/useCopyText.ts (20) · import
├─ app/composables/sidechat/useSideChat.ts (1) · import
│  ├─ ↪ app/composables/composer/useQuoteRequests.ts (3) · import
│  ├─ ↪ app/composables/panes/usePanes.ts (26) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ app/lib/sidechat/controller.ts (2) · import
│  │  ├─ ◆ @connectrpc/connect (30) · type
│  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/lib/sidechat/types.ts (4) · type
│  │  └─ ↪ app/utils/composer.ts (29) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ app/stores/sideChat.store.ts (1) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  │  ├─ ↪ app/lib/sidechat/controller.ts (2) · import
│  │  ├─ ↪ app/stores/session.store.ts (95) · import
│  │  └─ ◆ pinia (54) · import
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/sidechat/types.ts (4) · type
├─ ↪ app/utils/composer.ts (29) · auto
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
└─ ↪ modules/ui/types.ts (28) · type
```

</details>

<details>
<summary>app/components/simulator/Pane.vue · 25 edges</summary>

```text
app/components/simulator/Pane.vue
├─ ↪ app/composables/platform/useNow.ts (13) · import
├─ app/composables/simulator/useSessionSimulator.ts (1) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ app/lib/simulator/input.ts (1) · import
│  │  └─ ↪ modules/rpc/runtime/types.ts (31) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ app/stores/simulator.store.ts (1) · import
│  │  ├─ ↪ app/stores/session.store.ts (95) · import
│  │  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  │  ├─ ◆ pinia (54) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/rpc/runtime/types.ts (31) · type
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
└─ ↪ modules/ui/types.ts (28) · type
```

</details>

<details>
<summary>app/components/tasks/Pane.vue · 16 edges</summary>

```text
app/components/tasks/Pane.vue
├─ ↪ app/composables/panes/usePanes.ts (26) · import
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/lib/panes/activity.ts (2) · import
├─ ↪ app/lib/session/activity.ts (4) · import
├─ ↪ app/lib/session/teamwork.ts (4) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/tasks.store.ts (6) · auto
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/data/activity-panel/ActivityPanel.vue (2) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/types.ts (28) · type
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/terminal/Pane.vue · 46 edges</summary>

```text
app/components/terminal/Pane.vue
├─ app/components/terminal/View.vue (1) · view
│  ├─ app/components/terminal/Emulator.vue (1) · view
│  │  ├─ ◆ @xterm/xterm/css/xterm.css (1) · import
│  │  ├─ app/composables/terminal/useTerminalScreen.ts (1) · import
│  │  │  ├─ ◆ @xterm/addon-fit (1) · lazy
│  │  │  ├─ ◆ @xterm/addon-web-links (1) · lazy
│  │  │  ├─ ◆ @xterm/addon-webgl (1) · lazy
│  │  │  ├─ ◆ @xterm/xterm (2) · lazy+type
│  │  │  ├─ ↪ app/composables/settings/useAppearance.ts (17) · auto
│  │  │  ├─ ↪ app/lib/terminal/screen.ts (4) · import
│  │  │  ├─ ↪ app/themes/index.ts (16) · type
│  │  │  ├─ ↪ modules/platform/desktop.ts (35) · import
│  │  │  └─ ◆ vue (240) · import
│  │  └─ ↪ app/lib/terminal/screen.ts (4) · type
│  ├─ ↪ app/gen/harness/agent/v1/terminal_pb.ts (4) · type
│  ├─ ↪ app/lib/terminal/connection.ts (4) · type
│  ├─ ↪ app/lib/terminal/screen.ts (4) · type
│  └─ app/stores/terminal.store.ts (2) · auto
│     ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│     ├─ ↪ app/lib/operations.ts (18) · import
│     ├─ ↪ app/lib/session/client.ts (34) · import
│     └─ ◆ pinia (54) · import
├─ ↪ app/composables/platform/useCopyText.ts (20) · import
├─ app/composables/terminal/useTerminalTabs.ts (1) · import
│  ├─ ↪ app/composables/panes/usePanes.ts (26) · import
│  ├─ ↪ app/composables/panes/useShow.ts (10) · import
│  ├─ ↪ app/composables/terminal/useTerminalRequests.ts (4) · import
│  ├─ ↪ app/gen/harness/agent/v1/terminal_pb.ts (4) · type
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/terminal/connection.ts (4) · type
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/terminal.store.ts (2) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ app/lib/terminal/screen.ts (4) · type
│  └─ ◆ @xterm/xterm (2) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
└─ ↪ modules/ui/types.ts (28) · type
```

</details>

<details>
<summary>app/components/session/Create.vue · 34 edges</summary>

```text
app/components/session/Create.vue
├─ ↪ app/components/app/Mascot.vue (3) · view
├─ ↪ app/components/composer/Box.vue (2) · view
├─ app/components/composer/SessionControls.vue (2) · view ↓
├─ app/components/environment/DirectoryPicker.vue (6) · view ↓
├─ app/components/environment/FolderMenu.vue (2) · view
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
│  └─ ◆ vue (240) · import
├─ ↪ app/components/page/Header.vue (4) · view
├─ app/components/session/create/EnvMenu.vue (1) · view ↓
├─ app/components/session/create/ProjectImport.vue (1) · view ↓
├─ app/components/session/create/Worktree.vue (1) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ app/components/ssh/ConnectModal.vue (3) · view
├─ ↪ app/composables/composer/useSlashCommands.ts (5) · auto
├─ app/composables/session/useSessionDraft.ts (1) · import ↓
├─ ↪ app/gen/harness/agent/v1/ssh_hosts_pb.ts (6) · type
├─ app/gen/harness/cloud/v1/cloud_pb.ts (10) · type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ app/lib/ssh/index.ts (7) · import
├─ ↪ app/stores/ssh.store.ts (10) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ modules/ui/components/form/option/Option.vue (2) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  └─ ↪ modules/ui/utils/navigation.ts (5) · import
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
```

</details>

<details>
<summary>app/components/composer/SessionControls.vue · 26 edges</summary>

```text
app/components/composer/SessionControls.vue
├─ app/components/composer/Effort.vue (2) · view
│  ├─ ↪ app/utils/composer.ts (29) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ modules/ui/components/overlay/picker/Picker.vue (1) · view
│  │  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/utils/levels.ts (3) · import
├─ app/components/composer/Models.vue (3) · view
│  ├─ ↪ app/composables/settings/usePinnedKeys.ts (2) · import
│  ├─ ↪ app/lib/acp/modelChoices.ts (4) · import
│  ├─ ↪ app/lib/providers/types.ts (37) · import
│  ├─ ↪ app/lib/session/catalog.ts (8) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
├─ ↪ app/composables/composer/useSlashCommands.ts (5) · auto
├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · type
├─ ↪ app/lib/acp/modelChoices.ts (4) · type
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ app/utils/composer.ts (29) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
```

</details>

<details>
<summary>app/components/environment/DirectoryPicker.vue · 12 edges</summary>

```text
app/components/environment/DirectoryPicker.vue
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
├─ ↪ app/stores/environment.store.ts (9) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
├─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/session/create/EnvMenu.vue · 17 edges</summary>

```text
app/components/session/create/EnvMenu.vue
├─ ↪ app/gen/harness/agent/v1/ssh_hosts_pb.ts (6) · type
├─ ↪ app/gen/harness/cloud/v1/cloud_pb.ts (10) · import
├─ ↪ app/lib/ssh/index.ts (7) · import
├─ app/stores/cloud.store.ts (4) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @connectrpc/connect (30) · import
│  ├─ ↪ app/gen/harness/cloud/v1/cloud_pb.ts (10) · import
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  ├─ ↪ app/stores/access.store.ts (3) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/stores/ssh.store.ts (10) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/session/create/ProjectImport.vue · 21 edges</summary>

```text
app/components/session/create/ProjectImport.vue
├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
├─ app/lib/import/project.ts (4) · import
│  ├─ ◆ @connectrpc/connect (30) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/gen/harness/agent/v1/project_import_pb.ts (2) · type
│  ├─ app/lib/import/stream.ts (3) · import
│  │  ├─ ◆ @connectrpc/connect (30) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/import_pb.ts (5) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/import_sources_pb.ts (3) · type
│  │  ├─ ↪ app/lib/import/claudeCode.ts (4) · type
│  │  └─ ↪ app/lib/import/types.ts (9) · type
│  └─ ↪ modules/rpc/runtime/client.ts (19) · import
├─ app/stores/imports.store.ts (4) · auto
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/lib/operations.ts (18) · import
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  └─ ◆ pinia (54) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/composables/session/useSessionDraft.ts · 42 edges</summary>

```text
app/composables/session/useSessionDraft.ts
├─ app/composables/session/useSessionFolder.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (115) · import
│  ├─ ↪ app/composables/platform/useFolderPicker.ts (6) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/environment.store.ts (9) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  ├─ ↪ app/stores/ssh.store.ts (10) · import
│  ├─ ↪ app/utils/composer.ts (29) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ app/composables/session/useSessionLaunch.ts (1) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ app/composables/session/useSessionOptions.ts (1) · import
│  ├─ ↪ app/composables/session/useSessionDefaults.ts (4) · import
│  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
│  ├─ ↪ app/lib/acp/modelChoices.ts (4) · import
│  ├─ ↪ app/lib/session/catalog.ts (8) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · import
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ◆ vue (240) · import
├─ app/composables/session/useSessionPrompt.ts (1) · import
│  ├─ ↪ app/composables/composer/useComposerInput.ts (2) · import
│  ├─ ↪ app/composables/navigation/useDeepLinks.ts (3) · auto
│  ├─ ↪ app/lib/deeplink.ts (3) · type
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/ssh/index.ts (7) · import
├─ ↪ app/stores/issues.store.ts (12) · import
├─ ↪ app/stores/session.store.ts (95) · import
├─ ↪ app/stores/ssh.store.ts (10) · import
├─ ↪ app/utils/composer.ts (29) · import
├─ ↪ modules/locales/runtime.ts (354) · import
├─ ↪ modules/platform/ide.ts (5) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/session/Header.vue · 58 edges</summary>

```text
app/components/session/Header.vue
├─ app/components/composer/Tools.vue (1) · view
│  ├─ app/composables/composer/useComposerTools.ts (1) · import
│  │  ├─ ↪ app/composables/composer/useDemoRecordingPicker.ts (2) · auto
│  │  ├─ ↪ app/composables/panes/usePanes.ts (26) · auto
│  │  ├─ ↪ app/lib/panes/registry.ts (11) · import
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/stores/device.store.ts (12) · auto
│  │  ├─ ↪ app/stores/session.store.ts (95) · auto
│  │  ├─ app/utils/keepAwake.ts (1) · import
│  │  │  └─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ modules/platform/desktop.ts (35) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
├─ app/components/session/Title.vue (1) · view
│  ├─ ◆ @nuxt/ui (3) · type
│  ├─ ↪ app/composables/platform/useCopyText.ts (20) · import
│  ├─ app/composables/session/useSessionOpen.ts (1) · import
│  │  ├─ ↪ app/composables/panes/usePanes.ts (26) · auto
│  │  ├─ app/composables/session/useSessionDestinations.ts (2) · import
│  │  │  ├─ app/composables/environment/useRecentFolders.ts (2) · import
│  │  │  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
│  │  │  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  │  │  ├─ ↪ app/stores/environment.store.ts (9) · import
│  │  │  │  └─ ◆ vue (240) · import
│  │  │  ├─ ↪ app/lib/environment/types.ts (5) · import
│  │  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  │  ├─ ↪ app/stores/environment.store.ts (9) · import
│  │  │  └─ ◆ vue (240) · import
│  │  ├─ app/composables/terminal/useTerminalRequests.ts (4) · import
│  │  │  └─ ↪ app/composables/panes/usePanes.ts (26) · auto
│  │  ├─ ↪ app/lib/menu.ts (15) · type
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/stores/ssh.store.ts (10) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  ├─ ↪ modules/platform/desktop.ts (35) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/session/useSidebarMenu.ts (3) · import
│  ├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
│  ├─ ↪ app/composables/settings/useSettingsRead.ts (9) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · type
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/menu.ts (15) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/stores/styles.store.ts (8) · auto+import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
├─ ↪ app/composables/panes/usePanes.ts (26) · auto
├─ ↪ app/lib/panes/registry.ts (11) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
```

</details>

<details>
<summary>app/components/transcript/Frame.vue · 123 edges</summary>

```text
app/components/transcript/Frame.vue
├─ app/components/image/Viewer.vue (1) · view ↓
├─ app/components/markdown/Block.vue (11) · view ↓
├─ app/components/transcript/message/Actions.vue (1) · view
│  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  ├─ ↪ app/lib/session/delivery.ts (6) · import
│  ├─ ↪ app/utils/format.ts (22) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/transcript/message/Selection.vue (1) · view
│  ├─ ↪ app/composables/composer/useQuoteRequests.ts (3) · auto
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  └─ ↪ modules/locales/runtime.ts (354) · auto
├─ app/components/transcript/message/Thinking.vue (1) · view
│  ├─ ↪ app/composables/transcript/useStream.ts (2) · import
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/transcript/message/User.vue (1) · view ↓
├─ app/components/transcript/output/Files.vue (1) · view ↓
├─ app/components/transcript/output/Findings.vue (1) · view
│  ├─ ↪ app/composables/panes/useShow.ts (10) · auto
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/session/userTools.ts (6) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  └─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
├─ app/components/transcript/output/Visual.vue (1) · view ↓
├─ app/components/transcript/request/Computer.vue (1) · view ↓
├─ app/components/transcript/request/Permission.vue (1) · view ↓
├─ app/components/transcript/request/Plan.vue (1) · view
│  ├─ ↪ app/components/markdown/Block.vue (11) · view
│  ├─ app/composables/session/useCardDraft.ts (2) · auto
│  ├─ ↪ app/composables/transcript/useRequestReply.ts (2) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/utils/composer.ts (29) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
├─ app/components/transcript/request/Question.vue (1) · view ↓
├─ app/components/transcript/request/Site.vue (1) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/gen/harness/agent/v1/real_browser_pb.ts (4) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/browser.store.ts (7) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  └─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
├─ app/components/transcript/request/Skill.vue (1) · view
│  ├─ ↪ app/components/transcript/request/Device.vue (2) · view
│  ├─ ↪ app/composables/transcript/useDeviceRequest.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  └─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
├─ app/components/transcript/session/Card.vue (1) · view ↓
├─ app/components/transcript/session/Chapters.vue (1) · view
│  ├─ ↪ app/lib/session/links.ts (6) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ app/components/transcript/session/Event.vue (1) · view ↓
├─ app/components/transcript/session/Next.vue (1) · view
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ app/components/transcript/tool/Call.vue (2) · view ↓
├─ app/components/transcript/tool/Cluster.vue (1) · view ↓
├─ app/components/transcript/tool/Group.vue (1) · view
│  ├─ ↪ app/components/transcript/tool/Row.vue (2) · view
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ app/components/transcript/tool/Shell.vue (1) · view ↓
├─ app/components/transcript/tool/Task.vue (1) · view ↓
├─ app/components/transcript/tool/Todo.vue (1) · view
│  ├─ ↪ app/composables/panes/usePanes.ts (26) · import
│  ├─ app/lib/session/todoWork.ts (1) · import
│  │  ├─ ↪ app/lib/session/activity.ts (4) · import
│  │  └─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/transcript/tool/Worktree.vue (1) · view
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/utils/format.ts (22) · auto
│  ├─ ↪ app/utils/highlight.ts (9) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/composables/account/useReaction.ts (2) · import
│  ├─ ◆ ../../shared/reactions.ts (3) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/composer/useSlashCommands.ts (5) · auto
├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
├─ ↪ app/composables/panes/usePanes.ts (26) · auto
├─ app/composables/platform/useNow.ts (13) · auto
│  └─ ◆ vue (240) · import
├─ app/composables/transcript/useTranscriptActions.ts (1) · import ↓
├─ app/composables/transcript/useTranscriptViewport.ts (1) · import
│  ├─ ↪ app/lib/session/links.ts (6) · import
│  ├─ ↪ app/lib/session/transcript.ts (2) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/styles.store.ts (8) · type
│  └─ ◆ vue (240) · import
├─ app/lib/session/delivery.ts (6) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ app/lib/session/links.ts (6) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/slashCommands.ts (8) · import
├─ ↪ app/lib/session/turnState.ts (8) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ app/stores/styles.store.ts (8) · type
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/brand/mark/Mark.vue (6) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/image/Viewer.vue · 13 edges</summary>

```text
app/components/image/Viewer.vue
├─ app/composables/navigation/useImageViewer.ts (4) · auto
├─ ↪ app/lib/session/objects.ts (11) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ app/utils/tools.ts (15) · auto
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/utils/composer.ts (29) · import
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ app/utils/show.ts (3) · import
│  ├─ ◆ diff (1) · import
│  └─ ↪ modules/ui/utils/icons.ts (30) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
└─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
```

</details>

<details>
<summary>app/components/markdown/Block.vue · 10 edges</summary>

```text
app/components/markdown/Block.vue
├─ ◆ @nuxtjs/mdc (2) · type
├─ ↪ app/composables/settings/useAppearance.ts (17) · auto
├─ app/composables/transcript/useStream.ts (2) · import
│  └─ ◆ vue (240) · import
├─ app/utils/markdown.ts (1) · auto
│  ├─ ↪ app/themes/index.ts (16) · import
│  ├─ ◆ hast-util-from-html (1) · import
│  ├─ ◆ katex (1) · import
│  └─ ◆ temml (1) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/components/transcript/message/User.vue · 34 edges</summary>

```text
app/components/transcript/message/User.vue
├─ ↪ app/components/artifacts/Context.vue (2) · view
├─ app/components/transcript/message/Media.vue (1) · view
│  ├─ app/composables/transcript/useMessageFiles.ts (1) · import
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ modules/platform/download.ts (6) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
│  ├─ ↪ modules/ui/utils/icons.ts (30) · type
│  └─ ◆ vue (240) · import
├─ app/components/transcript/message/Review.vue (1) · view
│  ├─ ↪ app/utils/review.ts (3) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/transcript/tool/Output.vue (3) · view
│  └─ ↪ app/utils/highlight.ts (9) · type
├─ ↪ app/composables/navigation/useImageViewer.ts (4) · auto
├─ ↪ app/lib/library/artifactContext.ts (3) · import
├─ app/lib/plugins/ui.ts (2) · import
│  └─ ↪ app/lib/visual.ts (5) · import
├─ ↪ app/lib/session/delivery.ts (6) · import
├─ ↪ app/lib/session/objects.ts (11) · import
├─ ↪ app/lib/session/slashCommands.ts (8) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ app/lib/visual.ts (5) · import
├─ ↪ app/utils/highlight.ts (9) · import
├─ app/utils/review.ts (3) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/transcript/output/Files.vue · 15 edges</summary>

```text
app/components/transcript/output/Files.vue
├─ app/composables/files/useSentFiles.ts (2) · auto
│  ├─ ↪ app/composables/panes/usePanes.ts (26) · auto
│  ├─ ↪ app/lib/download.ts (4) · import
│  ├─ ↪ app/lib/session/objects.ts (11) · import
│  ├─ ↪ app/lib/session/userTools.ts (6) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/files.store.ts (8) · import
│  └─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/userTools.ts (6) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
└─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
```

</details>

<details>
<summary>app/components/transcript/output/Visual.vue · 20 edges</summary>

```text
app/components/transcript/output/Visual.vue
├─ app/composables/panes/useVisualFrame.ts (2) · import
│  ├─ ↪ app/composables/panes/useVisualPane.ts (3) · type
│  ├─ ↪ app/composables/settings/useAppearance.ts (17) · auto
│  ├─ ↪ app/lib/visual.ts (5) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/platform/identity.ts (6) · import
│  └─ ◆ vue (240) · import
├─ app/composables/panes/useVisualPane.ts (3) · auto
│  └─ ↪ app/composables/panes/usePanes.ts (26) · auto
├─ ↪ app/composables/platform/useCopyText.ts (20) · import
├─ app/lib/download.ts (4) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ modules/platform/download.ts (6) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (28) · view
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (25) · view
```

</details>

<details>
<summary>app/components/transcript/request/Computer.vue · 20 edges</summary>

```text
app/components/transcript/request/Computer.vue
├─ app/components/transcript/request/Device.vue (2) · view
│  ├─ ↪ app/composables/transcript/useDeviceRequest.ts (3) · type
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
│  └─ ↪ modules/ui/utils/icons.ts (30) · type
├─ app/composables/transcript/useDeviceRequest.ts (3) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/device.store.ts (12) · auto
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  ├─ ↪ modules/platform/desktop.ts (35) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/computer.ts (6) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
```

</details>

<details>
<summary>app/components/transcript/request/Permission.vue · 12 edges</summary>

```text
app/components/transcript/request/Permission.vue
├─ app/composables/transcript/useRequestReply.ts (2) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ↪ app/stores/recovery.store.ts (8) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
└─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
```

</details>

<details>
<summary>app/components/transcript/request/Question.vue · 10 edges</summary>

```text
app/components/transcript/request/Question.vue
├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
├─ ↪ app/composables/session/useCardDraft.ts (2) · auto
├─ ↪ app/lib/session/question.ts (2) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
└─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
```

</details>

<details>
<summary>app/components/transcript/session/Card.vue · 10 edges</summary>

```text
app/components/transcript/session/Card.vue
├─ app/components/transcript/session/Row.vue (2) · view
│  ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ app/lib/session/links.ts (6) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/transcript/session/Event.vue · 14 edges</summary>

```text
app/components/transcript/session/Event.vue
├─ app/components/account/Reaction.vue (2) · view
│  ├─ ◆ ../../shared/reactions.ts (3) · import
│  ├─ ↪ app/composables/account/useReaction.ts (2) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ ↪ app/components/transcript/session/Row.vue (2) · view
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ app/utils/format.ts (22) · auto+import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/transcript/tool/Call.vue · 51 edges</summary>

```text
app/components/transcript/tool/Call.vue
├─ ↪ app/components/diff/View.vue (2) · view
├─ app/components/transcript/tool/Agent.vue (1) · view
│  ├─ ↪ app/components/markdown/Block.vue (11) · view
│  ├─ ↪ app/components/transcript/tool/Description.vue (4) · import
│  ├─ ↪ app/composables/panes/usePanes.ts (26) · import
│  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/stores/tasks.store.ts (6) · auto
│  ├─ ↪ app/utils/format.ts (22) · auto
│  ├─ ↪ app/utils/tools.ts (15) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ app/components/transcript/tool/Description.vue (4) · import
├─ ↪ app/components/transcript/tool/Output.vue (3) · view
├─ app/components/transcript/tool/OutputToggle.vue (2) · view
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ app/composables/navigation/useImageViewer.ts (4) · auto
├─ ↪ app/composables/session/useSessionLinks.ts (4) · auto
├─ app/composables/transcript/useToolCall.ts (1) · import
│  ├─ ↪ app/composables/panes/useShow.ts (10) · auto
│  ├─ app/composables/transcript/useToolHeader.ts (2) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  │  ├─ ↪ app/lib/error.ts (83) · import
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/stores/session.store.ts (95) · auto
│  │  ├─ ↪ app/stores/tasks.store.ts (6) · auto
│  │  ├─ ↪ app/utils/tools.ts (15) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ↪ app/utils/highlight.ts (9) · import
│  ├─ ↪ app/utils/show.ts (3) · import
│  ├─ app/utils/toolOutput.ts (1) · import
│  │  ├─ ↪ app/lib/session/types.ts (155) · type
│  │  ├─ ↪ app/utils/highlight.ts (9) · import
│  │  └─ ↪ app/utils/tools.ts (15) · import
│  ├─ ↪ app/utils/tools.ts (15) · import
│  ├─ ↪ modules/platform/ide.ts (5) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/session/objects.ts (11) · import
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/utils/highlight.ts (9) · auto
├─ ↪ app/utils/tools.ts (15) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/transcript/tool/Cluster.vue · 24 edges</summary>

```text
app/components/transcript/tool/Cluster.vue
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ ↪ app/components/transcript/tool/Description.vue (4) · import
├─ app/components/transcript/tool/Row.vue (2) · view
│  ├─ ↪ app/components/transcript/tool/Call.vue (2) · view
│  ├─ ↪ app/components/transcript/tool/Description.vue (4) · import
│  ├─ ↪ app/composables/transcript/useToolHeader.ts (2) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/utils/tools.ts (15) · auto
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ app/composables/navigation/useImageViewer.ts (4) · auto
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ ↪ app/lib/session/objects.ts (11) · import
├─ app/lib/session/transcript.ts (2) · type
│  ├─ ↪ app/lib/session/links.ts (6) · import
│  ├─ ↪ app/lib/session/types.ts (155) · type
│  ├─ ↪ app/lib/session/userTools.ts (6) · import
│  └─ ↪ app/stores/styles.store.ts (8) · type
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ app/utils/tools.ts (15) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/transcript/tool/Shell.vue · 10 edges</summary>

```text
app/components/transcript/tool/Shell.vue
├─ ↪ app/components/transcript/tool/Output.vue (3) · view
├─ ↪ app/components/transcript/tool/OutputToggle.vue (2) · view
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ app/utils/highlight.ts (9) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/transcript/tool/Task.vue · 10 edges</summary>

```text
app/components/transcript/tool/Task.vue
├─ ↪ app/composables/panes/usePanes.ts (26) · auto
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ ↪ app/lib/session/types.ts (155) · type
├─ app/stores/tasks.store.ts (6) · auto
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  ├─ ↪ app/lib/session/delivery.ts (6) · import
│  └─ ◆ pinia (54) · import
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/composables/transcript/useTranscriptActions.ts · 19 edges</summary>

```text
app/composables/transcript/useTranscriptActions.ts
├─ ↪ app/composables/platform/useCopyText.ts (20) · import
├─ app/composables/speech/useReadAloud.ts (3) · auto
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ app/lib/speech/player.ts (1) · import
│  │  └─ ↪ app/lib/speech/types.ts (10) · type
│  ├─ ↪ app/lib/speech/speakable.ts (3) · import
│  ├─ ↪ app/lib/speech/types.ts (10) · import
│  ├─ ↪ app/stores/speech.store.ts (5) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/lib/session/attachments.ts (13) · import
├─ ↪ app/lib/session/recovery.ts (3) · import
├─ app/lib/session/turn.ts (1) · import
│  └─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/session/types.ts (155) · type
├─ ↪ app/lib/speech/speakable.ts (3) · import
├─ ↪ app/stores/session.store.ts (95) · auto
├─ ↪ modules/locales/runtime.ts (354) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/composables/panes/usePaneLayout.ts · 12 edges</summary>

```text
app/composables/panes/usePaneLayout.ts
├─ app/composables/panes/usePaneDrag.ts (1) · import
│  ├─ ↪ app/lib/panes/layout.ts (5) · import
│  ├─ ↪ app/lib/panes/registry.ts (11) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/panes/usePanes.ts (26) · import
├─ ↪ app/lib/panes/layout.ts (5) · import+type
├─ ↪ app/lib/panes/registry.ts (11) · type
├─ app/lib/panes/storage.ts (2) · import
│  ├─ ↪ app/lib/panes/layout.ts (5) · type
│  └─ ↪ app/lib/panes/registry.ts (11) · import
├─ ↪ app/stores/session.store.ts (95) · auto
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/stores/styles.store.ts · 14 edges</summary>

```text
app/stores/styles.store.ts
├─ ◆ @bufbuild/protobuf (115) · type
├─ ◆ @connectrpc/connect (30) · import
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
├─ ↪ app/gen/harness/common/v1/scope_pb.ts (8) · import
├─ app/gen/harness/sync/v1/sync_pb.ts (2) · import
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import+type
│  └─ ↪ app/gen/harness/common/v1/scope_pb.ts (8) · import+type
├─ ↪ app/lib/session/client.ts (34) · import
├─ app/lib/sharedRead.ts (9) · import
├─ ↪ modules/locales/runtime.ts (354) · import
├─ ◆ pinia (54) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/pages/issues.vue · 2 edges</summary>

```text
app/pages/issues.vue
├─ app/components/issues/Frame.vue (1) · view ↓
└─ ↪ app/components/page/Frame.vue (6) · view
```

</details>

<details>
<summary>app/components/issues/Frame.vue · 17 edges</summary>

```text
app/components/issues/Frame.vue
├─ app/components/issues/BoardForm.vue (1) · view ↓
├─ app/components/issues/Detail.vue (1) · view ↓
├─ ↪ app/components/issues/ProjectForm.vue (2) · view
├─ ↪ app/components/page/Shell.vue (6) · view
├─ app/composables/issues/useIssueWorkspace.ts (1) · import ↓
├─ app/lib/issues/types.ts (27) · import ↓
├─ app/stores/issues.store.ts (12) · import ↓
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
└─ ◆ pinia (54) · import
```

</details>

<details>
<summary>app/components/issues/BoardForm.vue · 21 edges</summary>

```text
app/components/issues/BoardForm.vue
├─ ↪ app/components/issues/Editor.vue (2) · view
├─ app/components/issues/TrackerBinding.vue (1) · view
│  ├─ ↪ app/composables/issues/useTrackerChoices.ts (3) · type
│  ├─ ↪ app/lib/issues/types.ts (27) · type
│  ├─ ↪ app/lib/library/types.ts (24) · import
│  ├─ ↪ app/stores/issues.store.ts (12) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  └─ ◆ vue (240) · import
├─ ↪ app/composables/issues/useTrackerChoices.ts (3) · import
├─ ↪ app/lib/issues/types.ts (27) · import
├─ ↪ app/lib/library/types.ts (24) · import
├─ ↪ app/stores/issues.store.ts (12) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
└─ ↪ modules/ui/components/form/input/Input.vue (62) · view
```

</details>

<details>
<summary>app/components/issues/Detail.vue · 23 edges</summary>

```text
app/components/issues/Detail.vue
├─ app/composables/issues/useIssueDetail.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  ├─ app/composables/issues/useIssueDrafts.ts (2) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/stores/issues.store.ts (12) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ app/stores/account.store.ts (8) · import
│  ├─ ↪ app/stores/issues.store.ts (12) · import
│  ├─ ↪ app/stores/session.store.ts (95) · auto
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/issues/types.ts (27) · import
├─ ↪ app/lib/library/types.ts (24) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
└─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
```

</details>

<details>
<summary>app/composables/issues/useIssueWorkspace.ts · 13 edges</summary>

```text
app/composables/issues/useIssueWorkspace.ts
├─ app/composables/issues/useIssueCreation.ts (1) · import
│  ├─ ↪ app/composables/issues/useIssueDrafts.ts (2) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ app/stores/issues.store.ts (12) · import
│  └─ ◆ vue (240) · import
├─ app/composables/issues/useIssueList.ts (1) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · type
│  ├─ ↪ app/stores/issues.store.ts (12) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/error.ts (83) · import
├─ ↪ app/lib/issues/types.ts (27) · import
├─ ↪ app/stores/issues.store.ts (12) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/lib/issues/types.ts · 18 edges</summary>

```text
app/lib/issues/types.ts
├─ ↪ app/gen/harness/agent/v1/trackers_pb.ts (6) · type
├─ app/gen/harness/library/v1/boards_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (6) · import+type
├─ app/gen/harness/library/v1/knowledge_connections_pb.ts (3) · type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (6) · import+type
├─ app/gen/harness/library/v1/projects_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (6) · import+type
├─ app/gen/harness/library/v1/tracker_connections_pb.ts (6) · import+type
│  ├─ ◆ @bufbuild/protobuf (115) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ modules/locales/runtime.ts (354) · import
└─ ↪ modules/rpc/runtime/fields.ts (14) · type
```

</details>

<details>
<summary>app/stores/issues.store.ts · 20 edges</summary>

```text
app/stores/issues.store.ts
├─ ↪ app/gen/harness/agent/v1/trackers_pb.ts (6) · import
├─ ↪ app/gen/harness/library/v1/boards_pb.ts (3) · import
├─ ↪ app/gen/harness/library/v1/projects_pb.ts (4) · import
├─ app/lib/issues/selection.ts (1) · import
│  ├─ ↪ app/lib/error.ts (83) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  └─ ◆ vue (240) · import
├─ ↪ app/lib/issues/types.ts (27) · type
├─ ↪ app/lib/operations.ts (18) · import
├─ ↪ app/lib/session/client.ts (34) · import
├─ ↪ app/stores/connection.store.ts (75) · import
├─ app/stores/trackers.store.ts (6) · import
│  ├─ ↪ app/gen/harness/agent/v1/trackers_pb.ts (6) · import
│  ├─ ↪ app/lib/operations.ts (18) · import
│  ├─ ↪ app/lib/session/client.ts (34) · import
│  ├─ ↪ app/stores/connection.store.ts (75) · import
│  ├─ ◆ pinia (54) · import
│  └─ ◆ vue (240) · import
├─ ◆ pinia (54) · import
└─ ◆ vue (240) · import
```

</details>

<details>
<summary>app/pages/knowledge.vue · 27 edges</summary>

```text
app/pages/knowledge.vue
├─ app/components/knowledge/Page.vue (1) · view
│  ├─ ↪ app/components/page/Shell.vue (6) · view
│  ├─ app/composables/knowledge/useKnowledgeBrowser.ts (1) · import
│  │  ├─ ◆ @bufbuild/protobuf (115) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/trackers_pb.ts (6) · import
│  │  ├─ ↪ app/lib/library/types.ts (24) · import
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/library.store.ts (10) · import
│  │  └─ ◆ vue (240) · import
│  ├─ app/composables/knowledge/useKnowledgeEditor.ts (1) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
│  │  ├─ ↪ app/lib/library/types.ts (24) · import
│  │  ├─ ↪ app/stores/connection.store.ts (75) · import
│  │  ├─ ↪ app/stores/library.store.ts (10) · import
│  │  ├─ ↪ modules/locales/runtime.ts (354) · import
│  │  └─ ◆ vue (240) · import
│  ├─ ↪ app/lib/library/types.ts (24) · import
│  ├─ ↪ modules/locales/runtime.ts (354) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (21) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
│  └─ modules/ui/components/form/textarea/Textarea.vue (15) · view
└─ ↪ app/components/page/Frame.vue (6) · view
```

</details>

<details>
<summary>app/pages/scheduled.vue · 81 edges</summary>

```text
app/pages/scheduled.vue
├─ ↪ app/components/page/Frame.vue (6) · view
└─ app/components/scheduled/Page.vue (1) · view
   ├─ ↪ app/components/page/Shell.vue (6) · view
   ├─ app/components/scheduled/Modal.vue (1) · view
   │  ├─ app/composables/schedule/useScheduleForm.ts (1) · import
   │  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
   │  │  ├─ ↪ app/lib/schedule/types.ts (6) · import
   │  │  ├─ ↪ app/stores/schedule.store.ts (2) · import
   │  │  ├─ ↪ modules/locales/runtime.ts (354) · import
   │  │  ├─ ↪ modules/ui/types.ts (28) · type
   │  │  └─ ◆ vue (240) · import
   │  ├─ ↪ app/lib/schedule/types.ts (6) · import
   │  ├─ ↪ modules/locales/runtime.ts (354) · auto
   │  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
   │  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
   │  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
   │  ├─ modules/ui/components/form/field/Field.vue (18) · view
   │  │  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · import
   │  │  └─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · import
   │  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
   │  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
   │  ├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
   │  ├─ modules/ui/components/layout/disclosure-row/DisclosureRow.vue (3) · view
   │  │  └─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
   │  ├─ modules/ui/components/layout/settings-select/SettingsSelect.vue (9) · view
   │  │  ├─ ↪ modules/ui/components/form/select/Select.vue (35) · import
   │  │  ├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · import
   │  │  └─ ↪ modules/ui/types.ts (28) · type
   │  ├─ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (20) · view
   │  │  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · import
   │  │  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (19) · import
   │  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
   ├─ app/components/settings/provider/Remove.vue (22) · view
   │  ├─ ↪ modules/locales/runtime.ts (354) · auto
   │  ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
   │  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
   │  ├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
   │  ├─ ↪ modules/ui/components/overlay/modal/Modal.vue (23) · view
   │  └─ ◆ vue (240) · import
   ├─ app/composables/schedule/useScheduleList.ts (1) · import
   │  ├─ ↪ app/composables/forms/useFormSubmission.ts (40) · import
   │  ├─ app/composables/settings/useSettingsAction.ts (18) · import
   │  │  ├─ ↪ app/lib/error.ts (83) · import
   │  │  └─ ◆ vue (240) · import
   │  ├─ ↪ app/lib/schedule/types.ts (6) · import
   │  ├─ app/stores/schedule.store.ts (2) · import
   │  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import
   │  │  ├─ ↪ app/lib/schedule/types.ts (6) · import
   │  │  ├─ ↪ app/lib/session/client.ts (34) · import
   │  │  ├─ ↪ app/lib/sharedRead.ts (9) · import
   │  │  ├─ ↪ app/stores/connection.store.ts (75) · import
   │  │  ├─ ↪ app/stores/environment.store.ts (9) · import
   │  │  ├─ ↪ app/stores/preferences.store.ts (6) · import
   │  │  ├─ ◆ pinia (54) · import
   │  │  └─ ◆ vue (240) · import
   │  ├─ ↪ modules/locales/runtime.ts (354) · import
   │  ├─ ◆ pinia (54) · import
   │  └─ ◆ vue (240) · import
   ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
   ├─ app/lib/schedule/templates.ts (1) · import
   │  ├─ ↪ app/lib/schedule/types.ts (6) · import
   │  ├─ ↪ modules/locales/runtime.ts (354) · import
   │  └─ ↪ modules/ui/utils/icons.ts (30) · type
   ├─ app/lib/schedule/types.ts (6) · import
   │  ├─ ◆ @bufbuild/protobuf (115) · import
   │  ├─ ↪ app/gen/harness/agent/v1/schedules_pb.ts (2) · import
   │  └─ ↪ modules/locales/runtime.ts (354) · import
   ├─ ↪ app/stores/session.store.ts (95) · auto
   ├─ ↪ modules/locales/runtime.ts (354) · auto
   ├─ modules/ui/components/brand/monogram/Monogram.vue (20) · view
   │  ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
   │  ├─ ↪ modules/ui/utils/icons.ts (30) · type
   │  ├─ ↪ modules/ui/utils/providerLogos.ts (3) · import
   │  └─ ◆ vue (240) · import
   ├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
   ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
   ├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
   ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (18) · view
   ├─ ↪ modules/ui/components/feedback/loader/Loader.vue (17) · view
   ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
   └─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (16) · view
```

</details>

<details>
<summary>app/themes/index.ts · 10 edges</summary>

```text
app/themes/index.ts
├─ ◆ app/themes/cloudy-morning-dark.json (1) · import
├─ ◆ app/themes/cloudy-morning-light.json (1) · import
├─ ◆ app/themes/colorblind-blue-yellow-dark.json (1) · import
├─ ◆ app/themes/colorblind-blue-yellow-light.json (1) · import
├─ ◆ app/themes/colorblind-red-green-dark.json (1) · import
├─ ◆ app/themes/colorblind-red-green-light.json (1) · import
├─ ◆ app/themes/macos-dark.json (1) · import
├─ ◆ app/themes/macos-light.json (1) · import
├─ ◆ app/themes/xlsft-dark.json (1) · import
└─ ◆ app/themes/xlsft-light.json (1) · import
```

</details>

### Outside the startup traversal

These additional roots have no detected path from the Nuxt entry. They may be used by other targets or runtime conventions. Check those consumers before removing code.

<details>
<summary>app/components/artifacts/Viewer.vue · 14 edges</summary>

```text
app/components/artifacts/Viewer.vue
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ ↪ app/composables/artifacts/useArtifactViewer.ts (2) · import
├─ ↪ app/composables/platform/useCopyText.ts (20) · import
├─ ↪ app/lib/library/types.ts (24) · import
├─ ↪ modules/locales/runtime.ts (354) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (140) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (63) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (69) · view
├─ ↪ modules/ui/components/form/input/Input.vue (62) · view
├─ ↪ modules/ui/components/form/select/Select.vue (35) · view
├─ ↪ modules/ui/components/form/toggle/Toggle.vue (27) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
└─ ↪ modules/ui/types.ts (28) · type
```

</details>

<details>
<summary>app/components/transcript/message/Link.vue · 3 edges</summary>

```text
app/components/transcript/message/Link.vue
├─ ↪ app/composables/session/useSessionLinks.ts (4) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/components/transcript/message/Reference.vue · 3 edges</summary>

```text
app/components/transcript/message/Reference.vue
├─ ↪ app/composables/panes/usePanes.ts (26) · auto
├─ ↪ modules/locales/runtime.ts (354) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (134) · view
```

</details>

<details>
<summary>app/gen/harness/agent/v1/auto_fix_pb.ts · 2 edges</summary>

```text
app/gen/harness/agent/v1/auto_fix_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/decision/v1/decision_pb.ts · 2 edges</summary>

```text
app/gen/harness/decision/v1/decision_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/ide/v1/bridge_pb.ts · 2 edges</summary>

```text
app/gen/harness/ide/v1/bridge_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/library/v1/transcripts_pb.ts · 2 edges</summary>

```text
app/gen/harness/library/v1/transcripts_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/objects/v1/objects_pb.ts · 3 edges</summary>

```text
app/gen/harness/objects/v1/objects_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
└─ ↪ app/gen/harness/common/v1/object_pb.ts (5) · import+type
```

</details>

<details>
<summary>app/gen/harness/prompts/v1/prompts_pb.ts · 2 edges</summary>

```text
app/gen/harness/prompts/v1/prompts_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/relay/v1/inbox_pb.ts · 3 edges</summary>

```text
app/gen/harness/relay/v1/inbox_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
└─ ↪ app/gen/harness/agent/v1/inbox_pb.ts (3) · import+type
```

</details>

<details>
<summary>app/gen/harness/relay/v1/relay_pb.ts · 15 edges</summary>

```text
app/gen/harness/relay/v1/relay_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (64) · import+type
├─ ↪ app/gen/harness/agent/v1/auto_fix_pb.ts (1) · import+type
├─ ↪ app/gen/harness/agent/v1/device_settings_pb.ts (3) · import+type
├─ ↪ app/gen/harness/agent/v1/session_diff_pb.ts (4) · import+type
├─ ↪ app/gen/harness/agent/v1/session_links_pb.ts (4) · import+type
├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (6) · import+type
├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (9) · import+type
├─ ↪ app/gen/harness/agent/v1/workflows_pb.ts (4) · import+type
├─ ↪ app/gen/harness/common/v1/errors_pb.ts (3) · import+type
└─ app/gen/harness/relay/v1/workflows_pb.ts (1) · import+type
   ├─ ◆ @bufbuild/protobuf (115) · type
   ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
   └─ ↪ app/gen/harness/agent/v1/workflows_pb.ts (4) · import+type
```

</details>

<details>
<summary>app/gen/harness/search/v1/search_pb.ts · 2 edges</summary>

```text
app/gen/harness/search/v1/search_pb.ts
├─ ◆ @bufbuild/protobuf (115) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/lib/files/index.ts · 2 edges</summary>

```text
app/lib/files/index.ts
├─ ↪ app/lib/files/connect.ts (2) · import
└─ ↪ app/lib/files/types.ts (8) · import+type
```

</details>
