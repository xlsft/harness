# Harness UI architecture

[Open the full-size review map](architecture.svg) · [Explore a file](dependencies.html) · [Find the owner](#find-the-owner) · [Full dependency tree](#full-dependency-tree)

[![Harness UI review map covering host startup, transport calls and replies, routes, panel registration, settings, message delivery and dependency counts](architecture.svg)](architecture.svg)

## Read the review map

Open the SVG at its original size and zoom into the numbered sections. Paths start at [packages/ui](../../packages/ui).

| Section | Review question | Trace in the source |
| --- | --- | --- |
| 01 · Startup | Which host selects the active client? | [app.vue](../../packages/ui/app/app.vue) chooses a platform. [Desktop startup](../../packages/ui/app/composables/platform/useDesktopStartup.ts) resolves the native endpoint. [Session initialization](../../packages/ui/app/lib/session/connection.ts) can resume an existing SSH tunnel. |
| 02 · Requests and replies | Who owns the live handle after a store call? | [Browser](../../packages/ui/app/composables/browser/useSessionBrowser.ts) registers frame and state callbacks. [Terminal tabs](../../packages/ui/app/composables/terminal/useTerminalTabs.ts) own selection and creation. [Terminal view](../../packages/ui/app/components/terminal/View.vue) owns the socket listeners. |
| 03 · Composition | Where does a route, panel or settings section enter the view? | [Pages](../../packages/ui/app/pages), the [panel metadata](../../packages/ui/app/lib/panes/registry.ts), [lazy views](../../packages/ui/app/lib/panes/views.ts) and [settings section selection](../../packages/ui/app/components/settings/Page.vue) are separate entry points. |
| 04 · Runtime handoffs | How does one feature change another without importing its implementation? | Compare the [route query](../../packages/ui/app/composables/settings/useSettingsModal.ts), a [consumed quote](../../packages/ui/app/composables/composer/useQuoteRequests.ts), a [terminal request](../../packages/ui/app/composables/terminal/useTerminalRequests.ts) and a [stream-driven target](../../packages/ui/app/composables/panes/useShow.ts). |
| 05 · Send and replay | Which operation confirms receipt and which event updates history? | [Composer](../../packages/ui/app/components/composer/Frame.vue) submits through the [session outbox](../../packages/ui/app/lib/session/outbox.ts). [Connect](../../packages/ui/modules/rpc/runtime/connect.ts) returns an RPC result independently of [subscription callbacks](../../packages/ui/app/lib/session/subscription.ts). The ordering shown is one possible execution. |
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
| Refresh a workspace | [Panel](../../packages/ui/modules/ui/components/layout/panel/Panel.vue) emits an intent. [Diff](../../packages/ui/app/components/diff/Pane.vue) binds a read and [Visual](../../packages/ui/app/components/visual/Pane.vue) changes the replay nonce. | Keep busy, disabled and hidden states independent. A replay does not need a transport. |
| Answer a plan | [Plan](../../packages/ui/app/components/transcript/request/Plan.vue) submits through [request actions](../../packages/ui/app/lib/session/requests.ts). A matching event reaches the [reducer](../../packages/ui/app/lib/session/reducer.ts). | Distinguish RPC completion from resolution of the pending request. |
| Run a code block | [Commands](../../packages/ui/app/lib/session/commands.ts) register the UUID before dispatch. [ProsePre](../../packages/ui/app/components/prose/ProsePre.vue) uses that identity to find inline output. | Replay should render one result for the same UUID. |
| Authorize a service | [Settings](../../packages/ui/app/composables/settings/useConnectionAuthorization.ts) and [MCP](../../packages/ui/app/composables/extensions/useConnectorSignIn.ts) share [action cancellation](../../packages/ui/app/composables/connections/useConnectionActions.ts). | The service chooses the polling interval. Closing a view cancels pending waits and suppresses late responses. |
| Accept a snapshot | [Session lifecycle](../../packages/ui/app/lib/session/lifecycle.ts) orders successful reads by resource for [the store](../../packages/ui/app/stores/session.store.ts) and [options](../../packages/ui/app/lib/session/options.ts). | Overlapping polls may finish in either order. A failed refresh does not erase a usable snapshot. |

### Extend a workspace panel

[PaneHost](../../packages/ui/app/components/pane/Host.vue) binds layout, full-screen navigation and close controls to the selected panel. [UiPanel](../../packages/ui/modules/ui/components/layout/panel/Panel.vue) places the title, tabs, actions and toolbar. A feature chooses the operation, captures the selection it belongs to and retires pending work when that selection changes. The [panel guide](app/components/pane/ARCHITECTURE.md) links the teardown tests.

| Interaction | What identifies the work? | What survives a change? |
| --- | --- | --- |
| [Edit a browser address](../../packages/ui/app/composables/browser/useBrowserNavigation.ts) | Active tab in the current browser connection | An update for the same tab preserves typing. Switching tabs replaces the address. |
| [Ask a side question](../../packages/ui/app/composables/sidechat/useSideChat.ts) | Local session, connection and selected chat | A late list preserves newly created tabs. Retired callbacks cannot close a replacement pane. |
| [Review a patch](../../packages/ui/app/composables/review/useDiffComments.ts) | File, side, line text and hunk | A shifted line keeps its comment. An unmatched draft remains editable above the patch. |
| [Send simulator input](../../packages/ui/app/lib/simulator/input.ts) | Device stream and captured pointer | Cancelling a gesture keeps the key batch. Detaching the stream discards both. |
| [Read an artifact](../../packages/ui/app/composables/artifacts/useArtifactViewer.ts) | Artifact ID, version and connection | A version read keeps accepted metadata changes. A save dialog stays bound to its original file. |

### Trace a session through the store

The [store guide](app/stores/ARCHITECTURE.md) maps operations to regression tests and shows how to reproduce delayed responses.

| Question | Start here | Follow the result |
| --- | --- | --- |
| Who chooses the client? | [Connection startup](../../packages/ui/app/lib/session/connection.ts) selects a transport and attaches SSH. | [Connection version](../../packages/ui/app/stores/connection.store.ts) invalidates reads. [Object URLs](../../packages/ui/app/lib/session/objects.ts) expire with their binding. |
| Who writes the model list? | [Session options](../../packages/ui/app/lib/session/options.ts) orders reads from startup, focus and provider settings together. | [Device operations](../../packages/ui/app/stores/device.store.ts) request a catalog-only update. A focus refresh can also reconcile the active model. |
| Which sessions stay live? | [Stream actions](../../packages/ui/app/lib/session/streams.ts) reserve capacity for a new subscription. | [Subscription](../../packages/ui/app/lib/session/subscription.ts) owns a single handle. [Replay](../../packages/ui/app/lib/session/replay.ts) checks log identity before reusing a cursor. |
| Who retries after a client restart? | [History](../../packages/ui/app/lib/session/history.ts) reopens an existing session. | [Lifecycle](../../packages/ui/app/lib/session/lifecycle.ts) shares the promise per store and session ID. Each caller retries its original operation once. |
| What can be changed in a pane? | [UI kit](modules/ui/ARCHITECTURE.md) owns tabs, refresh controls and empty states. | [File commands](../../packages/ui/app/composables/files/useFileCommands.ts) handle host-specific file actions. [Pull request editing](../../packages/ui/app/composables/review/usePullRequest.ts) owns the draft and revision. |

### Follow session changes

- [Launch](../../packages/ui/app/composables/session/useSessionLaunch.ts) sequences the initial send, host waiting and URL cleanup. [Creation](../../packages/ui/app/lib/session/creation.ts) owns local insertion. [Navigation](../../packages/ui/app/composables/session/useSessionNavigation.ts) handles an existing ID.
- [List reconciliation](../../packages/ui/app/lib/session/list.ts) protects membership while [metadata](../../packages/ui/app/lib/session/metadata.ts) resolves overlapping edits. [Sidebar grouping](../../packages/ui/app/composables/session/useSidebarSections.ts) only changes presentation.
- [Turn state](../../packages/ui/app/lib/session/turnState.ts) defines activity and pending requests. [Commands](../../packages/ui/app/lib/session/turnActions.ts) check session and client identity before recovering a stream.
- [Device preferences](../../packages/ui/app/lib/session/preferences.ts) sequence server snapshots. The [store guide](app/stores/ARCHITECTURE.md) walks through delayed responses and their expected outcomes.

### Trace a shared interaction

| Change | Shared behavior | What stays with the caller |
| --- | --- | --- |
| Add a provider | [Group](../../packages/ui/app/components/settings/provider/Group.vue) indexes presets and creates the connection. [Connect](../../packages/ui/app/components/settings/provider/Connect.vue) produces a draft. | Models supply the custom protocol editor. Search supplies the built-in status row. |
| Submit one of several actions | [useFormSubmission](../../packages/ui/app/composables/forms/useFormSubmission.ts) locks all actions of one form and maps the latest error. | A [board editor](../../packages/ui/app/components/issues/Editor.vue) checks deletion intent. The [device request controller](../../packages/ui/app/composables/transcript/useDeviceRequest.ts) checks locality. |
| Resolve an API | [useSessionClient](../../packages/ui/app/lib/session/client.ts) resolves the current client in the original window. | [Provider settings](../../packages/ui/app/lib/providers/settings.ts) isolate delayed results across connection changes. The domain determines when a missing client is acceptable. |
| Change a numeric limit | [UiInput](../../packages/ui/modules/ui/components/form/input/Input.vue) forwards browser constraints and preserves a string draft. | [Runner settings](app/components/settings/hosts/ARCHITECTURE.md) select units and convert only at submission. |

### Follow a store action

A component calls the public Pinia action. For a direct call, [bindOperations](../../packages/ui/app/lib/operations.ts) looks up the service at invocation and invokes the selected method on its original receiver. The returned value can be a synchronous handle. Pinia stores explicitly list the operations they expose. A new transport method remains private until the owner selects it.

| Scenario | Owner | Rule to preserve |
| --- | --- | --- |
| Reconnect during permission lookup | [Access](../../packages/ui/app/stores/access.store.ts) | Discard previous grants even when the same client object reconnects. |
| Schedule poll during a slow read | [Schedule](../../packages/ui/app/stores/schedule.store.ts) | Join the pending read. A completed mutation starts a fresh one. |
| Open a plugin link | [Extensions](../../packages/ui/app/stores/extensions.store.ts) | Reuse a row only for the requested folder. A fallback query leaves the visible list alone. |
| Change a usage report filter | [Usage](../../packages/ui/app/components/settings/account/Usage.vue) | A superseded read cannot replace totals, errors or the active loading state. |

### Trace a settings change

| Starting point | Who owns the read? | What ends the operation? |
| --- | --- | --- |
| [Session fields](../../packages/ui/app/composables/settings/usePreferenceFields.ts) | [Preferences](../../packages/ui/app/stores/preferences.store.ts) shares a pending read until update or disconnect. | Only the submitted key accepts the reply. [Agent limits](../../packages/ui/app/components/settings/sessions/Agents.vue) restore or accept five values together. |
| [Provider catalog](../../packages/ui/app/composables/settings/useProviderCatalog.ts) | [Providers](../../packages/ui/app/stores/providers.store.ts) retains presets for one connection and shares concurrent catalog reads. | A mutation forces a fresh list. A late result cannot replace a newer list in the view. |
| [Identity settings](../../packages/ui/app/composables/settings/useIdentitySettings.ts) | Each section supplies its own reader. The coordinator loads role choices and checks access. | [SSO](../../packages/ui/app/components/settings/identity/Sso.vue) refreshes after success and retains a rejected draft. |
| [Policy](../../packages/ui/app/composables/settings/usePolicyForm.ts) | [Page](../../packages/ui/app/components/settings/Page.vue) supplies the effective policy to the viewer. | The editor detaches lists before editing and builds the patch from the same field set. |

### Choose a lifetime for a shared control

| Scope | Reusable part | Responsibility of the feature |
| --- | --- | --- |
| Pending read | [createSharedRead](../../packages/ui/app/lib/sharedRead.ts) | The store decides when to invalidate a read and whether its result is still current. |
| Single submission | [useSubmissionLock](../../packages/ui/app/composables/forms/useFormSubmission.ts) | [Host settings](../../packages/ui/app/composables/hosts/useHostSettings.ts) owns the token and refresh. [MFA](../../packages/ui/app/components/settings/account/Mfa.vue) owns the selected action and code. |
| Boolean setting | [UiSettingsToggle](../../packages/ui/modules/ui/components/layout/settings-toggle/SettingsToggle.vue) | The owner chooses an editable draft, immediate patch or device action. A disabled setting stays visible with its explanation. |
| Machine registration | [Registration](../../packages/ui/app/components/settings/hosts/Registration.vue) | Hosts and runners supply audience fields, limits and extra configuration. |
| External agent | [ACP registry](../../packages/ui/app/composables/settings/useAcpRegistry.ts) | The session owns agent data and probe refresh. The registry controller owns filtering and per-agent progress. |

### Shared rendering and module boundaries

The [architecture tests](../../packages/ui/scripts/architecture/check.test.mjs) follow shared controls through helper modules, including type imports and Nuxt auto-imports. A path from the kit into application, store, platform or RPC code fails with the dependency chain. The locale runtime supplies translated labels. Feature components can reference RPC types directly. Runtime calls belong behind domain operations. Stores cannot import feature components or route pages directly.

The [Markdown block](../../packages/ui/app/components/markdown/Block.vue) owns the MDC cache key, math options and streaming caret for transcripts, agent reports, side chat, files, artifacts and release notes. Each instance keeps its own key during streaming and remounts MDC when the math font changes. Global Prose components customize individual tags. See [block tests](../../packages/ui/test/markdownBlock.test.ts).

The [pane host](../../packages/ui/app/components/pane/Host.vue) combines layout metadata with the selected lazy view. Layout and persistence use the registry without importing the views. The [UI workflow](../../.github/workflows/ui.yml) runs [dependency checks](../../packages/ui/scripts/architecture/check.test.mjs) after type checking. If a change introduces a cycle, follow the printed path and locate the contract or data owner that both sides need. The static check covers imports, type edges, Nuxt registrations and lazy imports discovered by the scanner. Runtime events are described separately in the interaction map.

### Inspect a change

Open [dependencies.html](dependencies.html) locally in a browser, or download the raw HTML file from GitHub first. Search for `app/components/app/Sidebar.vue`. The left column shows its consumers and the right column shows what it uses. Select a neighbor to recenter, filter by edge kind or follow the shortest path from Nuxt. Browser Back retraces your steps. All data is embedded.

For example, to review a change to the folder badge, follow `Sidebar.vue → useFolderProjects.ts → issues.store.ts`. The store reads projects and device bindings. The badge and the session group menu share [ancestor resolution](../../packages/ui/app/lib/issues/folder.ts). Verify a direct binding, an inherited binding, a similarly named sibling folder and a connection change while the read is pending.

The [development guide](../../packages/ui/README.md#development) covers running Nuxt and selecting a transport.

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

[Nuxt](../../packages/ui/nuxt.config.ts) discovers composables one directory below `app/composables`. Keep pure calculations and domain logic under `app/lib`. Follow the [package rules](../../packages/ui/AGENTS.md) and the [kit rules](../../packages/ui/modules/ui/AGENTS.md). When moving an operation, update the owning module's guide and its test links. Unresolved behavior belongs in the [review list](inactive-actions.md).

## Refresh the dependency tree

Run these commands from `packages/ui` after adding a page, changing a component name or moving imports. Nuxt supplies the component and auto-import registries. The generator updates the appendix, the embedded graph data in the HTML explorer and the SVG. Review the hand-written communication paths in [interactions.mjs](../../packages/ui/scripts/architecture/interactions.mjs) when an operation or event changes. The matrices and file counts come from the source graph. Keep hand-written explanations above it.

```sh
pnpm exec nuxt prepare
node --test scripts/architecture/check.test.mjs
node scripts/architecture/generate.mjs
node scripts/architecture/generate.mjs --check
```

<!-- Generated dependency tree -->

## Full dependency tree

**886 source files · 3957 internal edges · 534 edges to packages and assets.**

Paths start at `packages/ui`. Expand a branch to follow its dependencies. Every source expands once, on its first shortest path from a root. A ↪ marks another edge to a source already expanded elsewhere, including cycles. A ◆ ends at an external import or asset. The count in parentheses is the number of source files that reference that target.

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
| [modules/locales/runtime.ts](../../packages/ui/modules/locales/runtime.ts) | 315 |
| [app/lib/session/types.ts](../../packages/ui/app/lib/session/types.ts) | 159 |
| [modules/ui/components/element/button/Button.vue](../../packages/ui/modules/ui/components/element/button/Button.vue) | 128 |
| [modules/ui/components/element/icon/Icon.vue](../../packages/ui/modules/ui/components/element/icon/Icon.vue) | 112 |
| [app/stores/session.store.ts](../../packages/ui/app/stores/session.store.ts) | 91 |
| [app/stores/connection.store.ts](../../packages/ui/app/stores/connection.store.ts) | 71 |
| [app/lib/error.ts](../../packages/ui/app/lib/error.ts) | 68 |
| [modules/ui/components/feedback/notice/Notice.vue](../../packages/ui/modules/ui/components/feedback/notice/Notice.vue) | 65 |
| [modules/ui/components/form/input/Input.vue](../../packages/ui/modules/ui/components/form/input/Input.vue) | 57 |
| [app/gen/harness/agent/v1/agent_pb.ts](../../packages/ui/app/gen/harness/agent/v1/agent_pb.ts) | 51 |
| [modules/ui/components/element/icon-button/IconButton.vue](../../packages/ui/modules/ui/components/element/icon-button/IconButton.vue) | 41 |
| [modules/ui/components/form/select/Select.vue](../../packages/ui/modules/ui/components/form/select/Select.vue) | 39 |
| [app/composables/forms/useFormSubmission.ts](../../packages/ui/app/composables/forms/useFormSubmission.ts) | 36 |
| [modules/rpc/runtime/types.ts](../../packages/ui/modules/rpc/runtime/types.ts) | 35 |
| [app/lib/providers/types.ts](../../packages/ui/app/lib/providers/types.ts) | 31 |

### Entry points and descendants

A ↓ continues in a separate section named after the file. Branch sizes count the edges shown in each section.

<details>
<summary>nuxt.config.ts · 53 edges</summary>

```text
nuxt.config.ts
├─ ◆ @nuxt/eslint (1) · config
├─ ◆ @nuxt/ui (2) · config
├─ ◆ @nuxtjs/mdc (1) · config
├─ app/app.config.ts (1) · entry
├─ app/app.vue (1) · entry ↓
├─ ◆ app/assets/css/main.css (1) · config
├─ app/components/prose/ProseA.vue (1) · entry ↓
├─ app/components/prose/ProseBlockquote.vue (1) · entry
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
│  └─ app/composables/settings/useAppearance.ts (8) · auto
│     ├─ ↪ app/themes/index.ts (10) · import
│     ├─ ↪ modules/platform/desktop.ts (29) · import
│     └─ ◆ vue (211) · import
├─ app/plugins/no-text-suggestions.client.ts (1) · entry
├─ app/themes/index.ts (10) · import ↓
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
<summary>app/app.vue · 47 edges</summary>

```text
app/app.vue
├─ app/components/app/Build.vue (2) · view
│  └─ ↪ modules/locales/runtime.ts (315) · auto
├─ app/components/app/Regions.vue (1) · view
│  ├─ ↪ app/composables/accessibility/useScreenReader.ts (3) · auto
│  └─ ↪ modules/locales/runtime.ts (315) · auto
├─ app/components/desktop/SignIn.vue (1) · view ↓
├─ app/components/search/Modal.vue (1) · view ↓
├─ app/components/session/Move.vue (1) · view ↓
├─ app/components/settings/Modal.vue (1) · view ↓
├─ app/components/ssh/HostBar.vue (1) · view ↓
├─ app/components/web/Console.vue (1) · view ↓
├─ app/composables/accessibility/useScreenReader.ts (3) · auto
│  ├─ app/lib/a11y/announce.ts (1) · import
│  │  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  └─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ↪ app/stores/session.store.ts (91) · auto
├─ app/composables/notifications/useTurnNotifications.ts (1) · auto ↓
├─ app/composables/notifications/useUserNotifications.ts (1) · auto
│  ├─ app/lib/session/shown.ts (3) · import
│  ├─ app/lib/session/userTools.ts (6) · import
│  │  ├─ ↪ app/lib/session/shown.ts (3) · import
│  │  └─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ modules/platform/identity.ts (5) · import
├─ app/composables/platform/useDesktopStartup.ts (1) · import ↓
├─ app/composables/platform/useIdeHost.ts (1) · auto
│  ├─ ↪ app/composables/settings/useAppearance.ts (8) · auto
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  └─ ↪ modules/platform/ide.ts (5) · import
├─ app/composables/settings/useDeviceSettings.ts (1) · auto
│  ├─ ↪ app/composables/settings/useAppearance.ts (8) · auto
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/themes/index.ts (10) · type
│  └─ ◆ vue (211) · import
├─ app/lib/sound.ts (4) · import
├─ app/stores/session.store.ts (91) · auto ↓
├─ modules/locales/runtime.ts (315) · auto
├─ modules/platform/endpoint.ts (3) · import
│  └─ modules/rpc/runtime/token.ts (2) · import
├─ modules/platform/ide.ts (5) · import
└─ modules/ui/components/feedback/loader/Loader.vue (11) · view
   ├─ ↪ modules/locales/runtime.ts (315) · auto
   ├─ modules/ui/components/brand/mark/Mark.vue (3) · view
   └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/desktop/SignIn.vue · 11 edges</summary>

```text
app/components/desktop/SignIn.vue
├─ app/composables/account/useDesktopSignIn.ts (1) · import
│  ├─ app/lib/account/recent.ts (2) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ modules/platform/components/AppExternalLink.vue (13) · view
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ modules/ui/components/brand/wordmark/Wordmark.vue (3) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/search/Modal.vue · 45 edges</summary>

```text
app/components/search/Modal.vue
├─ app/composables/navigation/useSearchPalette.ts (1) · import
│  ├─ ↪ app/composables/navigation/useArtifactOpen.ts (2) · auto
│  ├─ ↪ app/composables/navigation/useSearch.ts (3) · auto
│  ├─ app/composables/navigation/useSearchResults.ts (1) · import
│  │  ├─ ↪ app/lib/search.ts (3) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ app/stores/search.store.ts (1) · import
│  │  │  ├─ ↪ app/lib/library/types.ts (21) · import
│  │  │  ├─ ↪ app/stores/library.store.ts (8) · import
│  │  │  ├─ ↪ app/stores/session.store.ts (91) · import
│  │  │  └─ ◆ pinia (48) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/panes/useShow.ts (9) · auto
│  ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
│  ├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
│  ├─ ↪ app/lib/library/types.ts (21) · import
│  ├─ ↪ app/lib/search.ts (3) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ modules/ui/utils/icons.ts (29) · type
│  ├─ ↪ modules/ui/utils/navigation.ts (5) · import
│  └─ ◆ vue (211) · import
├─ app/lib/search.ts (3) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ modules/ui/components/feedback/empty/Empty.vue (19) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/utils/icons.ts (29) · type
│  └─ ◆ vue (211) · import
├─ modules/ui/components/navigation/keys/Keys.vue (8) · view
├─ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/types.ts (31) · type
│  └─ ◆ vue (211) · import
├─ modules/ui/components/overlay/modal/Modal.vue (7) · view
│  └─ ◆ reka-ui (4) · import
└─ modules/ui/utils/navigation.ts (5) · import
```

</details>

<details>
<summary>app/components/session/Move.vue · 37 edges</summary>

```text
app/components/session/Move.vue
├─ app/composables/session/useSessionMove.ts (1) · import
│  ├─ app/composables/connections/useConnectionActions.ts (8) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  └─ ◆ vue (211) · import
│  ├─ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/hosts/useHostWork.ts (5) · auto
│  ├─ ↪ app/lib/hosts/types.ts (21) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/hosts.store.ts (10) · auto
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ app/utils/composer.ts (29) · auto
│  ├─ app/lib/menu.ts (14) · type
│  │  └─ ↪ modules/ui/utils/icons.ts (29) · type
│  ├─ app/lib/session/attachments.ts (13) · import
│  │  ├─ ◆ @bufbuild/protobuf (107) · import
│  │  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import
│  │  └─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ modules/ui/types.ts (31) · type
│  └─ modules/ui/utils/levels.ts (2) · import
│     └─ ↪ modules/ui/types.ts (31) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
├─ modules/ui/components/form/select/Select.vue (39) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  └─ ↪ modules/ui/types.ts (31) · type
├─ modules/ui/components/form/textarea/Textarea.vue (15) · view
└─ modules/ui/components/form/toggle/Toggle.vue (25) · view
```

</details>

<details>
<summary>app/components/settings/Modal.vue · 9 edges</summary>

```text
app/components/settings/Modal.vue
├─ app/components/settings/Page.vue (2) · view ↓
├─ app/composables/settings/useSettingsModal.ts (8) · auto
│  ├─ app/lib/settings.ts (2) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ↪ modules/ui/utils/icons.ts (29) · type
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
└─ ↪ modules/ui/components/overlay/modal/Modal.vue (7) · view
```

</details>

<details>
<summary>app/components/settings/Page.vue · 42 edges</summary>

```text
app/components/settings/Page.vue
├─ app/components/settings/about/Frame.vue (1) · view ↓
├─ app/components/settings/account/Profile.vue (1) · view ↓
├─ app/components/settings/account/Usage.vue (1) · view ↓
├─ app/components/settings/appearance/Frame.vue (1) · view ↓
├─ app/components/settings/audit/Frame.vue (1) · view ↓
├─ app/components/settings/chat/Frame.vue (1) · view ↓
├─ app/components/settings/computer/Frame.vue (1) · view ↓
├─ app/components/settings/connections/Catalog.vue (1) · view ↓
├─ app/components/settings/connections/CodeHosts.vue (1) · view ↓
├─ app/components/settings/hosts/Frame.vue (1) · view ↓
├─ app/components/settings/hosts/Remote.vue (1) · view ↓
├─ app/components/settings/hosts/Ssh.vue (1) · view ↓
├─ app/components/settings/identity/Ldap.vue (1) · view ↓
├─ app/components/settings/identity/Provisioning.vue (1) · view ↓
├─ app/components/settings/identity/Sso.vue (1) · view ↓
├─ app/components/settings/import/Frame.vue (1) · view ↓
├─ app/components/settings/models/Acp.vue (1) · view ↓
├─ app/components/settings/models/Images.vue (1) · view ↓
├─ app/components/settings/models/Local.vue (1) · view ↓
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
│  ├─ ↪ app/stores/connection.store.ts (71) · auto
│  ├─ ↪ app/stores/preferences.store.ts (8) · auto
│  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  ├─ ↪ modules/ui/types.ts (31) · type
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
└─ ↪ modules/ui/components/form/select/Select.vue (39) · view
```

</details>

<details>
<summary>app/components/settings/about/Frame.vue · 33 edges</summary>

```text
app/components/settings/about/Frame.vue
├─ ↪ app/components/app/Build.vue (2) · view
├─ ↪ app/components/app/Mascot.vue (2) · view
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ app/components/settings/about/Doctor.vue (1) · view
│  ├─ ↪ app/lib/doctor.ts (4) · type
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/stores/device.store.ts (13) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ app/composables/settings/useAboutActions.ts (1) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (17) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  ├─ ↪ app/stores/device.store.ts (13) · auto
│  └─ ↪ modules/platform/desktop.ts (29) · import
├─ app/composables/settings/useAboutVersions.ts (1) · import
│  ├─ ↪ app/composables/account/useAccountSession.ts (3) · import
│  ├─ ↪ app/composables/platform/useAppUpdate.ts (3) · auto
│  ├─ ↪ app/lib/releases.ts (2) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  ├─ app/stores/users.store.ts (8) · auto
│  │  ├─ ↪ app/lib/operations.ts (22) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  ├─ ↪ app/lib/users/types.ts (17) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
├─ ↪ modules/ui/components/brand/wordmark/Wordmark.vue (3) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/settings/account/Profile.vue · 53 edges</summary>

```text
app/components/settings/account/Profile.vue
├─ app/components/settings/account/Mfa.vue (1) · view
│  ├─ app/composables/account/useAccountMfa.ts (1) · import
│  │  ├─ ↪ app/composables/account/useAccountConnection.ts (3) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  │  ├─ ↪ app/stores/enterprise.store.ts (12) · auto
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (17) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
├─ app/components/settings/account/Password.vue (1) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/stores/account.store.ts (6) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  └─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
├─ app/composables/account/useAccountDevices.ts (1) · import
│  ├─ app/composables/account/useAccountConnection.ts (3) · import
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/settings/useActionConfirmation.ts (8) · import
│  ├─ ↪ app/lib/account/types.ts (8) · type
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/stores/account.store.ts (6) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ◆ vue (211) · import
├─ app/composables/account/useAccountProfile.ts (1) · import
│  ├─ ↪ app/composables/account/useAccountConnection.ts (3) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/lib/account/types.ts (8) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/stores/account.store.ts (6) · import
│  ├─ app/utils/avatar.ts (1) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/account/useAccountSession.ts (3) · import
├─ app/lib/account/time.ts (4) · import
│  └─ ↪ app/utils/format.ts (22) · import
├─ ↪ app/lib/account/types.ts (8) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/data/group-chip/GroupChip.vue (2) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
└─ modules/ui/utils/avatarColor.ts (3) · import
```

</details>

<details>
<summary>app/components/settings/account/Usage.vue · 32 edges</summary>

```text
app/components/settings/account/Usage.vue
├─ app/components/settings/account/UsageTable.vue (1) · view
│  ├─ ↪ app/lib/account/time.ts (4) · import
│  ├─ ↪ app/lib/usage/format.ts (3) · import
│  ├─ ↪ app/lib/usage/types.ts (9) · type
│  └─ ↪ modules/locales/runtime.ts (315) · auto
├─ app/composables/account/useUsageChart.ts (1) · import
│  ├─ ↪ app/lib/usage/format.ts (3) · import
│  ├─ app/lib/usage/series.ts (1) · import
│  │  └─ ↪ app/lib/usage/types.ts (9) · type
│  ├─ ↪ app/lib/usage/types.ts (9) · type
│  └─ ◆ vue (211) · import
├─ app/composables/settings/useUsageReport.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/usage/types.ts (9) · type
│  ├─ ↪ app/stores/account.store.ts (6) · auto
│  ├─ ↪ app/stores/enterprise.store.ts (12) · auto
│  ├─ app/stores/usage.store.ts (1) · auto
│  │  ├─ ↪ app/lib/operations.ts (22) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ ↪ modules/platform/download.ts (5) · import
│  └─ ◆ vue (211) · import
├─ app/lib/usage/format.ts (3) · import
│  └─ ↪ app/lib/usage/types.ts (9) · type
├─ app/lib/usage/types.ts (9) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ ↪ modules/ui/components/form/select/Select.vue (39) · view
```

</details>

<details>
<summary>app/components/settings/appearance/Frame.vue · 21 edges</summary>

```text
app/components/settings/appearance/Frame.vue
├─ app/components/settings/appearance/Code.vue (1) · view
│  └─ ↪ app/themes/index.ts (10) · type
├─ app/components/settings/appearance/Theme.vue (1) · view
│  └─ ↪ app/themes/index.ts (10) · type
├─ ↪ app/composables/accessibility/useScreenReader.ts (3) · auto
├─ app/composables/settings/useAppearanceSettings.ts (1) · import
│  ├─ ↪ app/composables/settings/useAppearance.ts (8) · import
│  ├─ ↪ app/themes/index.ts (10) · import
│  ├─ app/themes/vscode.ts (1) · import
│  │  └─ ↪ app/themes/index.ts (10) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/themes/index.ts (10) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (8) · view
├─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/components/settings/audit/Frame.vue · 33 edges</summary>

```text
app/components/settings/audit/Frame.vue
├─ app/components/settings/audit/Decisions.vue (1) · view
│  ├─ ↪ app/composables/settings/useAuditLog.ts (3) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  └─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ app/components/settings/audit/Mcp.vue (1) · view
│  ├─ ↪ app/composables/settings/useAuditLog.ts (3) · import
│  ├─ ↪ app/lib/mcp/types.ts (12) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  └─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ app/composables/settings/useAuditLog.ts (3) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/enterprise.store.ts (12) · import
│  ├─ ↪ modules/platform/download.ts (5) · import
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/lib/users/types.ts (17) · type
│  └─ ↪ modules/platform/download.ts (5) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
└─ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/chat/Frame.vue · 19 edges</summary>

```text
app/components/settings/chat/Frame.vue
├─ app/components/settings/chat/Editor.vue (1) · view
│  ├─ app/components/settings/chat/BotForm.vue (2) · view
│  │  ├─ ↪ app/lib/remote/types.ts (12) · type
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  │  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  │  ├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (8) · view
│  │  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
│  ├─ app/composables/settings/useChatBotForm.ts (3) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/remote/types.ts (12) · type
│  ├─ ↪ app/stores/remote.store.ts (5) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/computer/Frame.vue · 32 edges</summary>

```text
app/components/settings/computer/Frame.vue
├─ app/components/settings/computer/Chrome.vue (1) · view
│  ├─ app/composables/settings/useChromeSettings.ts (1) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  │  ├─ ↪ app/composables/settings/useSettingsRead.ts (5) · import
│  │  ├─ ↪ app/stores/device.store.ts (13) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
├─ app/components/settings/computer/Profile.vue (1) · view
│  ├─ app/composables/settings/useComputerSettings.ts (1) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/device.store.ts (13) · auto
│  │  ├─ ↪ modules/platform/desktop.ts (29) · import
│  │  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/session/computer.ts (6) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
│  ├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (8) · view
│  ├─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
│  └─ ↪ modules/ui/types.ts (31) · type
└─ ↪ app/stores/connection.store.ts (71) · import
```

</details>

<details>
<summary>app/components/settings/connections/Catalog.vue · 68 edges</summary>

```text
app/components/settings/connections/Catalog.vue
├─ app/components/settings/connections/Form.vue (1) · view
│  ├─ app/components/settings/connections/SignIn.vue (1) · view
│  │  ├─ ↪ app/lib/issues/types.ts (27) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  │  └─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  ├─ app/composables/review/useVcsChoices.ts (1) · auto
│  │  ├─ ↪ app/lib/issues/types.ts (27) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/vcs.store.ts (6) · import
│  │  └─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ app/composables/settings/useConnectionForm.ts (1) · import
│  │  ├─ ↪ app/composables/connections/useConnectionActions.ts (8) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/lib/issues/types.ts (27) · import
│  │  ├─ ↪ app/stores/trackers.store.ts (5) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
│  └─ ↪ modules/ui/types.ts (31) · type
├─ app/components/settings/connections/Group.vue (2) · view
├─ app/components/settings/connections/Row.vue (1) · view
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
│  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ app/components/settings/provider/Preset.vue (3) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
│  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ app/composables/settings/useConnectionAuthorization.ts (3) · import
│  ├─ ↪ app/composables/connections/useConnectionActions.ts (8) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · type
│  ├─ ↪ app/lib/poll.ts (4) · import
│  ├─ ↪ app/lib/vcs/types.ts (9) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/trackers.store.ts (5) · import
│  ├─ app/stores/vcs.store.ts (6) · import
│  │  ├─ ↪ app/lib/operations.ts (22) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  │  └─ ◆ pinia (48) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  ├─ modules/platform/github.ts (1) · import
│  │  └─ ↪ app/lib/vcs/types.ts (9) · type
│  └─ ◆ vue (211) · import
├─ app/composables/settings/useConnectionCatalog.ts (1) · import
│  ├─ app/composables/settings/useConnectionDirectory.ts (3) · import
│  │  ├─ ↪ app/composables/connections/useConnectionActions.ts (8) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ app/stores/trackers.store.ts (5) · auto
│  ├─ ↪ app/stores/users.store.ts (8) · auto
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/issues/types.ts (27) · import
├─ app/utils/providerLogos.ts (2) · import
│  └─ ↪ modules/ui/utils/providerLogos.ts (2) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/connections/CodeHosts.vue · 33 edges</summary>

```text
app/components/settings/connections/CodeHosts.vue
├─ app/components/settings/connections/GitLab.vue (1) · view
│  ├─ ↪ app/lib/vcs/types.ts (9) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ ↪ app/components/settings/connections/Group.vue (2) · view
├─ app/components/settings/provider/Form.vue (5) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ ↪ app/components/settings/provider/Preset.vue (3) · view
├─ app/composables/settings/useCodeHosts.ts (1) · import
│  ├─ app/composables/settings/useCodeHostForms.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useConnectionAuthorization.ts (3) · type
│  │  ├─ ↪ app/composables/settings/useConnectionDirectory.ts (3) · type
│  │  ├─ ↪ app/lib/vcs/types.ts (9) · type
│  │  ├─ ↪ app/stores/vcs.store.ts (6) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/settings/useConnectionAuthorization.ts (3) · import
│  ├─ ↪ app/composables/settings/useConnectionDirectory.ts (3) · import
│  ├─ ↪ app/lib/vcs/types.ts (9) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/users.store.ts (8) · auto
│  ├─ ↪ app/stores/vcs.store.ts (6) · auto
│  └─ ◆ vue (211) · import
├─ app/lib/vcs/types.ts (9) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/hosts/Frame.vue · 76 edges</summary>

```text
app/components/settings/hosts/Frame.vue
├─ app/components/settings/AddRow.vue (4) · view
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/settings/Secret.vue (4) · view
│  ├─ ↪ app/composables/platform/useCopyText.ts (17) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ app/components/settings/hosts/Machine.vue (1) · import
│  ├─ app/components/settings/hosts/Capacity.vue (2) · import
│  │  └─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ app/lib/hosts/types.ts (21) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ app/components/settings/hosts/Registration.vue (2) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ app/components/settings/hosts/Runners.vue (1) · view
│  ├─ ↪ app/components/settings/Secret.vue (4) · view
│  ├─ ↪ app/components/settings/hosts/Capacity.vue (2) · import
│  ├─ app/components/settings/hosts/Config.vue (1) · view
│  │  ├─ ↪ app/lib/hosts/types.ts (21) · type
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  │  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  │  ├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  │  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
│  ├─ ↪ app/components/settings/hosts/Registration.vue (2) · view
│  ├─ app/components/settings/hosts/Sessions.vue (1) · view
│  │  ├─ ↪ app/lib/hosts/types.ts (21) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ app/composables/hosts/useRunnerDirectory.ts (1) · import
│  │  ├─ ↪ app/composables/hosts/useHostSettings.ts (2) · import
│  │  ├─ ↪ app/lib/hosts/types.ts (21) · import
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/hosts.store.ts (10) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/hosts/types.ts (21) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
│  └─ ↪ modules/ui/types.ts (31) · type
├─ app/components/settings/hosts/Work.vue (1) · import
│  ├─ ↪ app/lib/hosts/types.ts (21) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ app/composables/hosts/useHostDirectory.ts (1) · import
│  ├─ app/composables/hosts/useHostSettings.ts (2) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/composables/settings/useActionConfirmation.ts (8) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  │  ├─ ↪ app/composables/users/useAccess.ts (10) · import
│  │  ├─ ↪ app/lib/hosts/types.ts (21) · import
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/hosts.store.ts (10) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/hosts/types.ts (21) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/enterprise.store.ts (12) · import
│  ├─ ↪ app/stores/hosts.store.ts (10) · import
│  ├─ ↪ modules/ui/types.ts (31) · type
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/hosts/Remote.vue · 43 edges</summary>

```text
app/components/settings/hosts/Remote.vue
├─ app/components/settings/hosts/RemoteControls.vue (1) · import
│  ├─ ↪ app/components/settings/chat/BotForm.vue (2) · view
│  ├─ app/components/settings/hosts/Destination.vue (1) · import
│  │  ├─ ↪ app/composables/hosts/useRemoteFolders.ts (2) · import
│  │  ├─ ↪ app/lib/hosts/types.ts (21) · type
│  │  ├─ ↪ app/lib/remote/types.ts (12) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  │  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  │  └─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (8) · view
│  ├─ app/components/settings/hosts/Link.vue (1) · import
│  │  ├─ ↪ app/lib/remote/types.ts (12) · type
│  │  └─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ app/composables/hosts/useRemoteSettings.ts (1) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ app/composables/hosts/useRemoteChat.ts (1) · import
│  │  │  ├─ ↪ app/composables/settings/useChatBotForm.ts (3) · import
│  │  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · type
│  │  │  ├─ ↪ app/lib/remote/types.ts (12) · type
│  │  │  ├─ ↪ app/stores/remote.store.ts (5) · auto
│  │  │  └─ ◆ vue (211) · import
│  │  ├─ ↪ app/composables/settings/useChatBotForm.ts (3) · import
│  │  ├─ ↪ app/lib/hosts/types.ts (21) · type
│  │  ├─ ↪ app/lib/remote/types.ts (12) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · auto
│  │  ├─ ↪ app/stores/hosts.store.ts (10) · auto
│  │  ├─ ↪ app/stores/preferences.store.ts (8) · auto
│  │  ├─ ↪ app/stores/remote.store.ts (5) · auto
│  │  ├─ ↪ app/stores/session.store.ts (91) · auto
│  │  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ ↪ app/lib/remote/types.ts (12) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
├─ ↪ app/stores/connection.store.ts (71) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/hosts/Ssh.vue · 11 edges</summary>

```text
app/components/settings/hosts/Ssh.vue
├─ ↪ app/components/settings/AddRow.vue (4) · view
├─ ↪ app/components/ssh/ConnectModal.vue (2) · view
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ app/lib/ssh/index.ts (7) · type
├─ ↪ app/stores/ssh.store.ts (5) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/identity/Ldap.vue · 33 edges</summary>

```text
app/components/settings/identity/Ldap.vue
├─ app/components/settings/identity/LdapFields.vue (1) · view
│  ├─ app/components/settings/identity/Attributes.vue (2) · view
│  │  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  └─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  ├─ ↪ app/components/settings/identity/Mappings.vue (3) · view
│  ├─ ↪ app/composables/settings/useLdapForm.ts (2) · type
│  ├─ ↪ app/lib/users/types.ts (17) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  ├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  ├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
├─ app/composables/settings/useLdapForm.ts (2) · import
│  ├─ app/composables/settings/useIdentitySettings.ts (4) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  │  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  │  ├─ ↪ app/composables/users/useRoles.ts (6) · auto
│  │  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/users/types.ts (17) · import
│  ├─ ↪ app/stores/users.store.ts (8) · auto
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/identity/Provisioning.vue · 21 edges</summary>

```text
app/components/settings/identity/Provisioning.vue
├─ ↪ app/components/settings/Secret.vue (4) · view
├─ app/components/settings/identity/Mappings.vue (3) · view
│  ├─ ↪ app/composables/users/useRoles.ts (6) · auto
│  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/lib/users/types.ts (17) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ app/composables/platform/useCopyText.ts (17) · import
├─ app/composables/settings/useScimForm.ts (1) · import
│  ├─ ↪ app/composables/settings/useActionConfirmation.ts (8) · import
│  ├─ ↪ app/composables/settings/useIdentitySettings.ts (4) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/stores/enterprise.store.ts (12) · auto
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/identity/Sso.vue · 30 edges</summary>

```text
app/components/settings/identity/Sso.vue
├─ app/components/settings/identity/ProviderFields.vue (1) · view
│  ├─ ↪ app/components/settings/identity/Attributes.vue (2) · view
│  ├─ ↪ app/components/settings/identity/Mappings.vue (3) · view
│  ├─ ↪ app/composables/platform/useCopyText.ts (17) · import
│  ├─ app/composables/settings/useSsoProviderForm.ts (2) · type
│  │  ├─ ↪ app/composables/settings/useActionConfirmation.ts (8) · import
│  │  ├─ ↪ app/composables/settings/useIdentitySettings.ts (4) · import
│  │  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  │  ├─ ↪ app/stores/enterprise.store.ts (12) · auto
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ app/composables/settings/useSsoSettings.ts (1) · import
│  ├─ ↪ app/composables/settings/useIdentitySettings.ts (4) · import
│  ├─ ↪ app/composables/settings/useSsoProviderForm.ts (2) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ app/lib/users/types.ts (17) · type
│  ├─ ↪ app/stores/enterprise.store.ts (12) · auto
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/enterprise/types.ts (21) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
```

</details>

<details>
<summary>app/components/settings/import/Frame.vue · 82 edges</summary>

```text
app/components/settings/import/Frame.vue
├─ app/components/settings/import/Claude.vue (1) · view
│  ├─ app/components/settings/CheckSwitch.vue (4) · view
│  │  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ app/components/settings/import/Actions.vue (2) · view
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  │  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
│  ├─ app/components/settings/import/Header.vue (3) · view
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  ├─ app/components/settings/import/Run.vue (2) · view
│  │  ├─ ↪ app/lib/import/types.ts (11) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ app/components/settings/import/Selection.vue (2) · view
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ app/composables/forms/useImportForm.ts (2) · import
│  │  ├─ app/composables/forms/useImportRun.ts (1) · import
│  │  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  │  ├─ ↪ app/lib/import/types.ts (11) · import
│  │  │  └─ ◆ vue (211) · import
│  │  ├─ ↪ app/composables/forms/useImportScan.ts (3) · import
│  │  ├─ ↪ app/lib/import/types.ts (11) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/imports.store.ts (4) · auto
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/import/claudeCode.ts (6) · import
│  ├─ app/lib/import/types.ts (11) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  └─ ◆ virtua/vue (7) · import
├─ app/components/settings/import/Project.vue (1) · view
│  ├─ app/components/settings/import/Folder.vue (2) · view
│  │  ├─ app/composables/forms/useImportFolder.ts (1) · import
│  │  │  ├─ ↪ app/composables/environment/useRecentFolders.ts (2) · import
│  │  │  ├─ ↪ app/composables/platform/useFolderPicker.ts (5) · import
│  │  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  │  ├─ ↪ modules/platform/desktop.ts (29) · import
│  │  │  └─ ◆ vue (211) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  │  └─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ app/components/settings/import/Header.vue (3) · view
│  ├─ ↪ app/composables/forms/useImportScan.ts (3) · import
│  ├─ ↪ app/lib/import/project.ts (6) · import
│  ├─ ↪ app/stores/imports.store.ts (4) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
├─ app/components/settings/import/Source.vue (1) · view
│  ├─ ↪ app/components/settings/CheckSwitch.vue (4) · view
│  ├─ ↪ app/components/settings/import/Actions.vue (2) · view
│  ├─ ↪ app/components/settings/import/Folder.vue (2) · view
│  ├─ ↪ app/components/settings/import/Header.vue (3) · view
│  ├─ ↪ app/components/settings/import/Run.vue (2) · view
│  ├─ ↪ app/components/settings/import/Selection.vue (2) · view
│  ├─ ↪ app/composables/forms/useImportForm.ts (2) · import
│  ├─ ↪ app/lib/import/sources.ts (5) · import
│  ├─ ↪ app/lib/import/types.ts (11) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
├─ app/composables/forms/useImportScan.ts (3) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  └─ ◆ vue (211) · import
├─ app/lib/import/sources.ts (5) · type
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/import_sources_pb.ts (3) · type
│  ├─ ↪ app/lib/import/stream.ts (3) · import
│  ├─ ↪ app/lib/import/types.ts (11) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ app/stores/connection.store.ts (71) · auto
├─ ↪ app/stores/imports.store.ts (4) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/settings/models/Acp.vue · 21 edges</summary>

```text
app/components/settings/models/Acp.vue
├─ ↪ app/composables/platform/useCopyText.ts (17) · import
├─ app/composables/settings/useAcpRegistry.ts (1) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  ├─ ↪ app/lib/acp/types.ts (6) · type
│  ├─ app/stores/acp.store.ts (1) · import
│  │  ├─ ↪ app/lib/operations.ts (22) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/acp/types.ts (6) · import
├─ ↪ app/lib/limits/format.ts (4) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
└─ ↪ modules/ui/components/layout/disclosure-row/DisclosureRow.vue (5) · view
```

</details>

<details>
<summary>app/components/settings/models/Images.vue · 51 edges</summary>

```text
app/components/settings/models/Images.vue
├─ app/components/settings/models/ImageAdd.vue (1) · view
│  ├─ app/components/settings/models/ImageRoles.vue (2) · view
│  │  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ app/lib/images/types.ts (8) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/form/field/Field.vue (17) · view
├─ app/components/settings/models/ImageRow.vue (1) · view
│  ├─ ↪ app/components/settings/models/ImageRoles.vue (2) · view
│  ├─ app/composables/settings/useImageModelEditors.ts (2) · type
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/lib/images/types.ts (8) · type
│  │  ├─ ↪ app/stores/images.store.ts (2) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/images/types.ts (8) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ app/composables/settings/useImageSettings.ts (1) · import
│  ├─ ↪ app/composables/settings/useImageModelEditors.ts (2) · import
│  ├─ ↪ app/lib/images/types.ts (8) · type
│  ├─ app/stores/images.store.ts (2) · auto
│  │  ├─ ↪ app/lib/operations.ts (22) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ app/stores/models.store.ts (2) · auto
│  │  ├─ ↪ app/lib/operations.ts (22) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ ↪ app/stores/preferences.store.ts (8) · auto
│  ├─ ↪ app/stores/providers.store.ts (11) · auto
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ modules/rpc/runtime/localModels.ts (7) · type
│  └─ ◆ vue (211) · import
├─ app/lib/images/types.ts (8) · type
├─ ↪ app/lib/issues/types.ts (27) · import
├─ ↪ app/utils/providerLogos.ts (2) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/models/Local.vue · 20 edges</summary>

```text
app/components/settings/models/Local.vue
├─ ↪ app/components/settings/AddRow.vue (4) · view
├─ ↪ app/components/settings/provider/Form.vue (5) · view
├─ app/composables/settings/useLocalModels.ts (1) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  ├─ ↪ app/stores/device.store.ts (13) · auto
│  ├─ ↪ app/stores/models.store.ts (2) · auto
│  ├─ ↪ modules/rpc/runtime/localModels.ts (7) · type
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ modules/rpc/runtime/localModels.ts (7) · type
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/localmodels_pb.ts (2) · import
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
└─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
```

</details>

<details>
<summary>app/components/settings/models/Providers.vue · 45 edges</summary>

```text
app/components/settings/models/Providers.vue
├─ app/components/settings/models/Card.vue (1) · view ↓
├─ app/components/settings/models/Classifier.vue (1) · view ↓
├─ app/components/settings/models/Custom.vue (2) · view
│  ├─ ↪ app/components/settings/provider/Form.vue (5) · view
│  ├─ ↪ app/lib/providers/types.ts (31) · import+type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ app/components/settings/models/Slots.vue (1) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · import+type
│  ├─ ↪ app/stores/device.store.ts (13) · auto
│  ├─ ↪ app/stores/providers.store.ts (11) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
├─ app/components/settings/models/Tuning.vue (1) · view
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · import+type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  └─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ app/components/settings/provider/Group.vue (2) · view ↓
├─ app/composables/settings/useProviderCatalog.ts (2) · import ↓
├─ ↪ app/lib/error.ts (68) · import
├─ app/lib/providers/types.ts (31) · type
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/device.store.ts (13) · auto
├─ app/stores/providers.store.ts (11) · auto
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  ├─ ↪ app/lib/sharedRead.ts (8) · import
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/models/Card.vue · 73 edges</summary>

```text
app/components/settings/models/Card.vue
├─ app/components/settings/models/Balance.vue (1) · type+view
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/limits/types.ts (6) · type
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ↪ app/stores/limits.store.ts (2) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ app/components/settings/models/Credentials.vue (1) · type+view
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ↪ app/stores/providers.store.ts (11) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ app/components/settings/models/Custom.vue (2) · view
├─ app/components/settings/models/Discovery.vue (1) · type+view
│  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  ├─ app/composables/settings/useProviderModels.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/lib/providers/types.ts (31) · type
│  │  ├─ ↪ app/stores/providers.store.ts (11) · auto
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ app/components/settings/models/Enabled.vue (1) · view
│  ├─ ↪ app/components/settings/CheckSwitch.vue (4) · view
│  ├─ app/components/settings/models/Efforts.vue (1) · view
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  └─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ app/composables/settings/useEnabledModels.ts (1) · import
│  │  ├─ ↪ app/composables/session/useSessionDefaults.ts (4) · auto
│  │  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  │  ├─ ↪ app/lib/providers/types.ts (31) · type
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/stores/providers.store.ts (11) · auto
│  │  ├─ ↪ app/stores/session.store.ts (91) · auto
│  │  ├─ ↪ app/utils/composer.ts (29) · import
│  │  └─ ◆ vue (211) · import
│  ├─ app/composables/settings/useModelPricing.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  │  ├─ ↪ app/lib/providers/types.ts (31) · type
│  │  ├─ ↪ app/stores/providers.store.ts (11) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ↪ app/utils/composer.ts (29) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  └─ ◆ vue (211) · import
├─ ↪ app/components/settings/provider/Choice.vue (3) · view
├─ app/components/settings/provider/Header.vue (2) · view
│  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · type
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ app/composables/settings/useProviderCard.ts (8) · import
│  ├─ ↪ app/composables/connections/useConnectionActions.ts (8) · import
│  ├─ ↪ app/composables/settings/useActionConfirmation.ts (8) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ↪ app/stores/providers.store.ts (11) · auto
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/providers/types.ts (31) · type
├─ ↪ app/stores/connection.store.ts (71) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/components/settings/models/Classifier.vue · 14 edges</summary>

```text
app/components/settings/models/Classifier.vue
├─ ↪ app/lib/providers/types.ts (31) · import
├─ app/stores/classifier.store.ts (3) · auto
│  ├─ app/lib/providers/settings.ts (2) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/lib/providers/types.ts (31) · type
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
└─ ↪ modules/ui/components/form/select/Select.vue (39) · view
```

</details>

<details>
<summary>app/components/settings/provider/Group.vue · 18 edges</summary>

```text
app/components/settings/provider/Group.vue
├─ ↪ app/components/settings/AddRow.vue (4) · view
├─ app/components/settings/provider/Connect.vue (1) · view
│  ├─ app/components/settings/provider/Field.vue (1) · view
│  │  ├─ ↪ app/lib/providers/types.ts (31) · type
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
│  │  └─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ app/components/settings/provider/Form.vue (5) · view
│  ├─ ↪ app/lib/providers/types.ts (31) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ ↪ app/components/settings/provider/Preset.vue (3) · view
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ app/lib/providers/types.ts (31) · import
├─ ↪ app/stores/providers.store.ts (11) · auto
└─ ↪ modules/locales/runtime.ts (315) · auto
```

</details>

<details>
<summary>app/composables/settings/useProviderCatalog.ts · 11 edges</summary>

```text
app/composables/settings/useProviderCatalog.ts
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ app/lib/providers/types.ts (31) · type
├─ ↪ app/stores/classifier.store.ts (3) · import
├─ ↪ app/stores/connection.store.ts (71) · import
├─ ↪ app/stores/providers.store.ts (11) · import
├─ app/stores/searchSettings.store.ts (2) · import
│  ├─ ↪ app/lib/providers/settings.ts (2) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · import
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/components/settings/policy/Frame.vue · 33 edges</summary>

```text
app/components/settings/policy/Frame.vue
├─ app/components/settings/policy/Entries.vue (1) · view
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
├─ app/components/settings/policy/Notice.vue (2) · view
│  ├─ ↪ app/lib/enterprise/policy.ts (3) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  └─ ◆ vue (211) · import
├─ app/components/settings/policy/Sections.vue (1) · import
│  ├─ ↪ app/composables/settings/usePolicyForm.ts (2) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
├─ app/composables/settings/usePolicyForm.ts (2) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ ↪ app/lib/enterprise/policy.ts (3) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ app/stores/enterprise.store.ts (12) · auto
│  └─ ◆ vue (211) · import
├─ app/lib/enterprise/policy.ts (3) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
└─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (8) · view
```

</details>

<details>
<summary>app/components/settings/search/Frame.vue · 29 edges</summary>

```text
app/components/settings/search/Frame.vue
├─ app/components/settings/provider/Choice.vue (3) · view
│  ├─ ↪ app/components/settings/CheckSwitch.vue (4) · view
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ↪ app/stores/classifier.store.ts (3) · auto
│  ├─ ↪ app/stores/searchSettings.store.ts (2) · auto
│  └─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ app/components/settings/provider/Group.vue (2) · view
├─ app/components/settings/search/Card.vue (1) · view
│  ├─ ↪ app/components/settings/provider/Choice.vue (3) · view
│  ├─ ↪ app/components/settings/provider/Header.vue (2) · view
│  ├─ app/components/settings/search/Options.vue (1) · view
│  │  ├─ ↪ app/lib/providers/types.ts (31) · type
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  └─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  ├─ ↪ app/composables/settings/useProviderCard.ts (8) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ app/composables/settings/useProviderCatalog.ts (2) · import
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ app/lib/providers/types.ts (31) · import+type
├─ ↪ app/stores/providers.store.ts (11) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/sessions/Frame.vue · 55 edges</summary>

```text
app/components/settings/sessions/Frame.vue
├─ ↪ app/components/settings/policy/Notice.vue (2) · view
├─ app/components/settings/sessions/Agents.vue (1) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/stores/preferences.store.ts (8) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
│  └─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
├─ app/components/settings/sessions/Compaction.vue (1) · view
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
│  ├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (8) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
├─ app/components/settings/sessions/Modes.vue (1) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/composables/session/useSessionDefaults.ts (4) · auto
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  ├─ ↪ app/composables/settings/useSettingsRead.ts (5) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/stores/users.store.ts (8) · auto
│  ├─ ↪ app/utils/composer.ts (29) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
│  ├─ ↪ modules/ui/utils/icons.ts (29) · type
│  └─ ◆ vue (211) · import
├─ app/components/settings/sessions/PullRequests.vue (1) · view
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
├─ app/components/settings/sessions/Tools.vue (1) · view
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
├─ app/composables/session/useSessionDefaults.ts (4) · auto
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ app/utils/composer.ts (29) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
```

</details>

<details>
<summary>app/components/settings/sessions/Hooks.vue · 15 edges</summary>

```text
app/components/settings/sessions/Hooks.vue
├─ app/composables/settings/useHookSettings.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ app/composables/settings/useSettingsRead.ts (5) · import
│  ├─ ↪ app/stores/device.store.ts (13) · import
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
```

</details>

<details>
<summary>app/components/settings/sessions/Memory.vue · 21 edges</summary>

```text
app/components/settings/sessions/Memory.vue
├─ app/composables/settings/useMemorySettings.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  ├─ ↪ app/composables/settings/useSettingsRead.ts (5) · import
│  ├─ ↪ app/lib/library/types.ts (21) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ app/stores/memory.store.ts (1) · import
│  │  ├─ ↪ app/lib/library/types.ts (21) · type
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
```

</details>

<details>
<summary>app/components/settings/sessions/Sandbox.vue · 18 edges</summary>

```text
app/components/settings/sessions/Sandbox.vue
├─ app/composables/settings/usePreferenceFields.ts (7) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/preferences.store.ts (8) · import
│  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  └─ ◆ vue (211) · import
├─ app/composables/settings/useSettingsRead.ts (5) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/stores/device.store.ts (13) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
└─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
```

</details>

<details>
<summary>app/components/settings/speech/Frame.vue · 36 edges</summary>

```text
app/components/settings/speech/Frame.vue
├─ app/components/settings/speech/Kind.vue (1) · view
│  ├─ ↪ app/components/settings/provider/Form.vue (5) · view
│  ├─ app/composables/settings/useSpeechChoices.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useSpeechProviders.ts (2) · type
│  │  ├─ ↪ app/composables/speech/useReadAloud.ts (3) · auto
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/lib/speech/player.ts (2) · import
│  │  ├─ ↪ app/lib/speech/types.ts (10) · import
│  │  ├─ ↪ app/stores/speech.store.ts (5) · auto
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  ├─ ↪ modules/ui/types.ts (31) · type
│  │  └─ ◆ vue (211) · import
│  ├─ app/composables/settings/useSpeechProviders.ts (2) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/lib/speech/types.ts (10) · type
│  │  ├─ ↪ app/stores/speech.store.ts (5) · auto
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/speech/useReadAloud.ts (3) · auto
│  ├─ ↪ app/lib/speech/types.ts (10) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
│  ├─ ↪ modules/ui/components/brand/monogram/Monogram.vue (15) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  ├─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
│  ├─ ↪ modules/ui/components/layout/settings-select/SettingsSelect.vue (8) · view
│  └─ ↪ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
├─ ↪ app/lib/error.ts (68) · import
├─ app/lib/speech/types.ts (10) · type
├─ app/stores/speech.store.ts (5) · auto
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  └─ ◆ pinia (48) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
```

</details>

<details>
<summary>app/components/settings/users/Frame.vue · 78 edges</summary>

```text
app/components/settings/users/Frame.vue
├─ ↪ app/components/settings/Secret.vue (4) · view
├─ app/components/settings/users/Connections.vue (1) · view
│  ├─ ↪ app/composables/settings/useActionConfirmation.ts (8) · import
│  ├─ app/composables/users/useUserConnections.ts (1) · import
│  │  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  │  ├─ ↪ app/lib/users/types.ts (17) · type
│  │  ├─ ↪ app/stores/users.store.ts (8) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/account/time.ts (4) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ app/components/settings/users/Fields.vue (1) · view
│  ├─ ↪ app/composables/users/useRoles.ts (6) · auto
│  ├─ ↪ app/composables/users/useUserActions.ts (2) · import
│  ├─ ↪ app/lib/users/types.ts (17) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ app/components/settings/users/Groups.vue (1) · view
│  ├─ app/components/settings/users/Quota.vue (2) · view
│  │  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  │  └─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ ↪ app/composables/users/useDirectoryEditor.ts (2) · import
│  ├─ ↪ app/composables/users/useRoles.ts (6) · auto
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ app/lib/users/types.ts (17) · type
│  ├─ ↪ app/stores/enterprise.store.ts (12) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/layout/disclosure-row/DisclosureRow.vue (5) · view
│  └─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
├─ app/components/settings/users/Limits.vue (1) · view
│  ├─ ↪ app/components/settings/users/Quota.vue (2) · view
│  ├─ ↪ app/lib/enterprise/types.ts (21) · type
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/stores/enterprise.store.ts (12) · auto
│  └─ ↪ modules/locales/runtime.ts (315) · auto
├─ app/composables/users/useUserActions.ts (2) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  ├─ ↪ app/composables/users/useAccess.ts (10) · auto
│  ├─ app/composables/users/useDirectorySelection.ts (2) · import
│  │  ├─ ↪ app/composables/settings/useActionConfirmation.ts (8) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/users/useRoles.ts (6) · auto
│  ├─ ↪ app/composables/users/useUserDirectory.ts (2) · type
│  ├─ ↪ app/lib/users/types.ts (17) · type
│  ├─ ↪ app/stores/enterprise.store.ts (12) · import
│  ├─ ↪ app/stores/users.store.ts (8) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/platform/download.ts (5) · import
│  └─ ◆ vue (211) · import
├─ app/composables/users/useUserDirectory.ts (2) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/sharedRead.ts (8) · import
│  ├─ ↪ app/lib/users/types.ts (17) · type
│  ├─ ↪ app/stores/users.store.ts (8) · auto
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/account/time.ts (4) · import
├─ app/lib/users/types.ts (17) · type
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/data/avatar/Avatar.vue (2) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/layout/disclosure-row/DisclosureRow.vue (5) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/settings/users/Roles.vue · 22 edges</summary>

```text
app/components/settings/users/Roles.vue
├─ ↪ app/composables/users/useAccess.ts (10) · auto
├─ app/composables/users/useDirectoryEditor.ts (2) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/composables/settings/useSettingsAction.ts (17) · import
│  ├─ ↪ app/composables/users/useDirectorySelection.ts (2) · import
│  └─ ◆ vue (211) · import
├─ app/composables/users/useRoles.ts (6) · auto
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import
│  ├─ ↪ app/stores/access.store.ts (2) · import
│  └─ ◆ pinia (48) · import
├─ ↪ app/lib/enterprise/types.ts (21) · type
├─ app/stores/enterprise.store.ts (12) · auto
│  ├─ ↪ app/lib/mcp/types.ts (12) · type
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  └─ ◆ pinia (48) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
├─ ↪ modules/ui/components/layout/disclosure-row/DisclosureRow.vue (5) · view
└─ ↪ modules/ui/components/layout/settings-section/SettingsSection.vue (30) · view
```

</details>

<details>
<summary>app/components/ssh/HostBar.vue · 16 edges</summary>

```text
app/components/ssh/HostBar.vue
├─ ↪ app/stores/session.store.ts (91) · auto
├─ app/stores/ssh.store.ts (5) · auto
│  ├─ app/lib/operations.ts (22) · import
│  ├─ app/lib/ssh/index.ts (7) · import
│  │  ├─ ◆ @connectrpc/connect (31) · type
│  │  ├─ app/gen/harness/agent/v1/ssh_hosts_pb.ts (1) · import
│  │  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  └─ modules/rpc/runtime/client.ts (29) · import
│  │     ├─ ◆ @bufbuild/protobuf (107) · type
│  │     └─ ◆ @connectrpc/connect (31) · import
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/web/Console.vue · 19 edges</summary>

```text
app/components/web/Console.vue
├─ ↪ app/components/settings/Page.vue (2) · view
├─ app/composables/platform/useWebConsole.ts (1) · import
│  ├─ app/composables/users/useAccess.ts (10) · auto
│  │  ├─ app/stores/access.store.ts (2) · import
│  │  │  ├─ ↪ app/lib/enterprise/types.ts (21) · import+type
│  │  │  ├─ ↪ app/stores/session.store.ts (91) · import
│  │  │  ├─ ◆ pinia (48) · import
│  │  │  └─ ◆ vue (211) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/platform/endpoint.ts (3) · type
│  ├─ modules/platform/web.ts (1) · import
│  │  └─ ↪ modules/platform/endpoint.ts (3) · import
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/brand/wordmark/Wordmark.vue (3) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
└─ ↪ modules/ui/components/form/input/Input.vue (57) · view
```

</details>

<details>
<summary>app/composables/notifications/useTurnNotifications.ts · 15 edges</summary>

```text
app/composables/notifications/useTurnNotifications.ts
├─ app/lib/session/notificationSound.ts (1) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ app/lib/sound.ts (4) · type
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/sound.ts (4) · import
├─ ↪ app/stores/session.store.ts (91) · auto
└─ modules/platform/desktop.ts (29) · import
   ├─ ◆ @tauri-apps/api/core (1) · lazy
   ├─ ◆ @tauri-apps/api/event (1) · lazy
   ├─ ◆ @tauri-apps/plugin-dialog (1) · lazy
   ├─ ◆ @tauri-apps/plugin-notification (1) · lazy
   ├─ ◆ @tauri-apps/plugin-opener (1) · lazy
   ├─ app/lib/deeplink.ts (3) · type
   ├─ ↪ app/lib/sound.ts (4) · import
   └─ ↪ modules/locales/runtime.ts (315) · import
```

</details>

<details>
<summary>app/composables/platform/useDesktopStartup.ts · 22 edges</summary>

```text
app/composables/platform/useDesktopStartup.ts
├─ app/composables/navigation/useDeepLinks.ts (2) · auto
│  ├─ ↪ app/lib/deeplink.ts (3) · import
│  └─ ↪ modules/platform/desktop.ts (29) · import
├─ app/composables/platform/useAppUpdate.ts (3) · auto
│  ├─ ↪ app/composables/platform/useRunningWork.ts (2) · auto
│  ├─ app/lib/releases.ts (2) · import
│  ├─ app/stores/preferences.store.ts (8) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  ├─ app/lib/sharedRead.ts (8) · import
│  │  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  │  ├─ ◆ pinia (48) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ ◆ vue (211) · import
├─ app/composables/platform/useRunningWork.ts (2) · auto
│  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  └─ ↪ app/stores/session.store.ts (91) · auto
├─ app/composables/platform/useSidecarMonitor.ts (1) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/platform/desktop.ts (29) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/stores/session.store.ts · 54 edges</summary>

```text
app/stores/session.store.ts
├─ app/gen/harness/agent/v1/agent_pb.ts (51) · type ↓
├─ app/lib/session/commands.ts (1) · import ↓
├─ app/lib/session/connection.ts (1) · import ↓
├─ app/lib/session/creation.ts (1) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/options.ts (2) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ app/lib/session/history.ts (1) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/tree.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ app/lib/session/lifecycle.ts (11) · import
├─ app/lib/session/list.ts (1) · import ↓
├─ app/lib/session/metadata.ts (2) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ app/lib/session/options.ts (2) · import ↓
├─ app/lib/session/outbox.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/lib/session/delivery.ts (5) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ app/lib/session/preferences.ts (1) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  └─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ app/lib/session/reducer.ts (8) · import ↓
├─ app/lib/session/requests.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ app/lib/session/streams.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/subscription.ts (2) · import
│  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/session/subscription.ts (2) · import ↓
├─ app/lib/session/turnActions.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/lib/session/lifecycle.ts (11) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/streams.ts (2) · import
│  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ ↪ modules/platform/identity.ts (5) · import
└─ ◆ pinia (48) · import
```

</details>

<details>
<summary>app/gen/harness/agent/v1/agent_pb.ts · 128 edges</summary>

```text
app/gen/harness/agent/v1/agent_pb.ts
├─ ◆ @bufbuild/protobuf (107) · type
├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import+type
├─ app/gen/harness/agent/v1/browser_pb.ts (6) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/computer_use_pb.ts (6) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/demo_recording_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/computer_use_pb.ts (6) · import+type
├─ app/gen/harness/agent/v1/device_settings_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/diagnostics_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/doctor_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/files_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/hooks_pb.ts (5) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/ide_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/import_pb.ts (5) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/import_sources_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/import_pb.ts (5) · import+type
├─ app/gen/harness/agent/v1/inbox_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (8) · import+type
│  └─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · import+type
├─ app/gen/harness/agent/v1/limits_pb.ts (1) · import+type ↓
├─ app/gen/harness/agent/v1/localmodels_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/managed_policy_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/mcp_pb.ts (5) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ app/gen/harness/mcp/v1/mcp_pb.ts (7) · import+type
│     ├─ ◆ @bufbuild/protobuf (107) · type
│     ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│     └─ ↪ app/gen/harness/common/v1/scope_pb.ts (4) · import+type
├─ app/gen/harness/agent/v1/pr_create_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/pr_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/preview_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/project_import_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/import_pb.ts (5) · import+type
├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (8) · import+type
├─ app/gen/harness/agent/v1/real_browser_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/sandbox_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/schedules_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/session_diff_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/session_links_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/shell_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/sidechat_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import+type
├─ app/gen/harness/agent/v1/simulator_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (9) · import+type
├─ app/gen/harness/agent/v1/speech_pb.ts (2) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ app/gen/harness/speech/v1/speech_pb.ts (2) · import+type
│     ├─ ◆ @bufbuild/protobuf (107) · type
│     └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/subagents_pb.ts (12) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/teamwork_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/terminal_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/user_tools_pb.ts (1) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/agent/v1/workflows_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · import+type
├─ app/gen/harness/agent/v1/worktree_setup_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
└─ app/gen/harness/llm/v1/content_pb.ts (16) · import+type
   ├─ ◆ @bufbuild/protobuf (107) · type
   ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
   └─ app/gen/harness/common/v1/object_pb.ts (6) · import+type
      ├─ ◆ @bufbuild/protobuf (107) · type
      └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/agent/v1/limits_pb.ts · 16 edges</summary>

```text
app/gen/harness/agent/v1/limits_pb.ts
├─ ◆ @bufbuild/protobuf (107) · type
├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
└─ app/gen/harness/llm/v1/limits_pb.ts (3) · import+type
   ├─ ◆ @bufbuild/protobuf (107) · type
   ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
   └─ app/gen/harness/llm/v1/providers_pb.ts (5) · import+type
      ├─ ◆ @bufbuild/protobuf (107) · type
      ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
      ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import+type
      └─ app/gen/harness/llm/v1/gateway_pb.ts (2) · import+type
         ├─ ◆ @bufbuild/protobuf (107) · type
         ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
         ├─ app/gen/harness/common/v1/errors_pb.ts (2) · import+type
         │  ├─ ◆ @bufbuild/protobuf (107) · type
         │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
         └─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import+type
```

</details>

<details>
<summary>app/lib/session/commands.ts · 55 edges</summary>

```text
app/lib/session/commands.ts
├─ ↪ app/lib/session/delivery.ts (5) · import
├─ app/lib/session/inlineShells.ts (1) · import
└─ modules/rpc/runtime/types.ts (35) · type
   ├─ app/gen/harness/agent/v1/agent_commands.ts (2) · type
   │  ├─ ◆ @connectrpc/connect (31) · type
   │  └─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
   ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
   ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · type
   ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · type
   ├─ ↪ app/lib/account/types.ts (8) · type
   ├─ ↪ app/lib/acp/types.ts (6) · type
   ├─ ↪ app/lib/browser/types.ts (10) · type
   ├─ app/lib/doctor.ts (4) · type
   │  └─ ↪ app/gen/harness/agent/v1/doctor_pb.ts (2) · import
   ├─ ↪ app/lib/enterprise/types.ts (21) · type
   ├─ app/lib/environment/types.ts (7) · type
   │  └─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
   ├─ ↪ app/lib/extensions/types.ts (26) · type
   ├─ ↪ app/lib/files/sessionDiff.ts (10) · type
   ├─ app/lib/files/types.ts (9) · type
   ├─ ↪ app/lib/hosts/types.ts (21) · type
   ├─ ↪ app/lib/images/types.ts (8) · type
   ├─ app/lib/import/claudeCode.ts (6) · type
   │  ├─ ↪ app/lib/import/types.ts (11) · import+type
   │  └─ ↪ modules/locales/runtime.ts (315) · import
   ├─ ↪ app/lib/import/project.ts (6) · type
   ├─ ↪ app/lib/import/sources.ts (5) · type
   ├─ ↪ app/lib/inbox/types.ts (8) · type
   ├─ ↪ app/lib/issues/types.ts (27) · type
   ├─ ↪ app/lib/library/types.ts (21) · type
   ├─ app/lib/limits/types.ts (6) · type
   ├─ ↪ app/lib/mcp/types.ts (12) · type
   ├─ ↪ app/lib/plugins/types.ts (16) · type
   ├─ ↪ app/lib/providers/types.ts (31) · type
   ├─ ↪ app/lib/remote/types.ts (12) · type
   ├─ ↪ app/lib/schedule/types.ts (9) · type
   ├─ ↪ app/lib/session/attachments.ts (13) · type
   ├─ ↪ app/lib/session/catalog.ts (5) · type
   ├─ ↪ app/lib/session/context.ts (7) · type
   ├─ ↪ app/lib/session/objects.ts (10) · type
   ├─ ↪ app/lib/session/slashCommands.ts (10) · type
   ├─ ↪ app/lib/session/types.ts (159) · type
   ├─ app/lib/sidechat/types.ts (5) · type
   │  └─ ↪ app/lib/session/types.ts (159) · type
   ├─ ↪ app/lib/speech/types.ts (10) · type
   ├─ ↪ app/lib/ssh/index.ts (7) · type
   ├─ app/lib/terminal/types.ts (6) · type
   │  └─ app/lib/terminal/connection.ts (6) · type
   │     ├─ ↪ modules/rpc/runtime/socket.retry.ts (2) · import
   │     └─ ↪ modules/rpc/runtime/socket.ts (2) · import
   ├─ ↪ app/lib/usage/types.ts (9) · type
   ├─ ↪ app/lib/users/types.ts (17) · type
   ├─ ↪ app/lib/vcs/types.ts (9) · type
   ├─ ↪ modules/rpc/runtime/client.ts (29) · type
   └─ ↪ modules/rpc/runtime/localModels.ts (7) · type
```

</details>

<details>
<summary>app/lib/session/connection.ts · 6 edges</summary>

```text
app/lib/session/connection.ts
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
├─ ↪ app/lib/session/lifecycle.ts (11) · import
├─ ↪ app/lib/session/objects.ts (10) · import
├─ ↪ app/stores/ssh.store.ts (5) · import
├─ modules/rpc/runtime/index.ts (2) · import ↓
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>modules/rpc/runtime/index.ts · 5 edges</summary>

```text
modules/rpc/runtime/index.ts
├─ modules/rpc/runtime/connect.ts (1) · import ↓
├─ ↪ modules/rpc/runtime/localModels.ts (7) · import+type
├─ modules/rpc/runtime/mock.ts (1) · import ↓
├─ ↪ modules/rpc/runtime/token.ts (2) · import
└─ ↪ modules/rpc/runtime/types.ts (35) · type
```

</details>

<details>
<summary>modules/rpc/runtime/connect.ts · 174 edges</summary>

```text
modules/rpc/runtime/connect.ts
├─ ◆ @connectrpc/connect (31) · type
├─ ◆ @connectrpc/connect-web (1) · import
├─ ↪ app/gen/harness/agent/v1/agent_commands.ts (2) · import
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
├─ ↪ app/gen/harness/agent/v1/computer_use_pb.ts (6) · type
├─ ↪ app/gen/harness/agent/v1/hooks_pb.ts (5) · import
├─ ↪ app/gen/harness/agent/v1/session_links_pb.ts (4) · import
├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import
├─ app/lib/account/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ app/gen/harness/auth/v1/auth_pb.ts (7) · import
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  └─ ↪ app/gen/harness/common/v1/object_pb.ts (6) · import+type
│  ├─ ↪ app/lib/account/types.ts (8) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/acp/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/lib/acp/types.ts (6) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/browser/connect.ts (2) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · import
│  ├─ ↪ app/gen/harness/agent/v1/real_browser_pb.ts (3) · import
│  ├─ ↪ app/lib/browser/connection.ts (8) · import
│  ├─ ↪ app/lib/browser/types.ts (10) · import
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ app/lib/doctor.ts (4) · import
├─ app/lib/enterprise/connect.ts (1) · import ↓
├─ app/lib/environment/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/lib/environment/types.ts (7) · import
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/extensions/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/extensions_pb.ts (4) · import
│  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  ├─ ↪ app/lib/plugins/connect.ts (3) · import
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/files/connect.ts (2) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/files_pb.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/session_diff_pb.ts (3) · import
│  ├─ ↪ app/lib/files/sessionDiff.ts (10) · type
│  ├─ ↪ app/lib/files/types.ts (9) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ app/lib/files/sessionDiff.ts (10) · type
├─ app/lib/hosts/connect.ts (1) · import ↓
├─ app/lib/images/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ app/gen/harness/llm/v1/images_pb.ts (1) · import
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  └─ ↪ app/gen/harness/llm/v1/providers_pb.ts (5) · import+type
│  ├─ ↪ app/gen/harness/llm/v1/providers_pb.ts (5) · import
│  ├─ ↪ app/lib/images/types.ts (8) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/import/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/import_pb.ts (5) · type
│  ├─ ↪ app/lib/import/claudeCode.ts (6) · type
│  ├─ ↪ app/lib/import/stream.ts (3) · import
│  ├─ ↪ app/lib/import/types.ts (11) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ app/lib/import/project.ts (6) · import
├─ ↪ app/lib/import/sources.ts (5) · import
├─ ↪ app/lib/inbox/types.ts (8) · type
├─ app/lib/issues/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/trackers_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/library/v1/boards_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/library/v1/knowledge_connections_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/library/v1/projects_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (7) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/library/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/library_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/agent/v1/trackers_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/library/v1/artifacts_pb.ts (3) · import+type
│  ├─ ↪ app/gen/harness/library/v1/knowledge_pb.ts (4) · import
│  ├─ app/lib/library/artifactUrl.ts (1) · import
│  ├─ ↪ app/lib/library/types.ts (21) · import
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/limits/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/auth/v1/admin_pb.ts (5) · import
│  ├─ ↪ app/gen/harness/llm/v1/limits_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/llm/v1/providers_pb.ts (5) · import
│  ├─ ↪ app/lib/limits/types.ts (6) · import+type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/mcp/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (7) · import
│  ├─ ↪ app/lib/mcp/types.ts (12) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ app/lib/plugins/connect.ts (3) · import
├─ app/lib/providers/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import
│  ├─ ↪ app/gen/harness/llm/v1/gateway_pb.ts (2) · type
│  ├─ ↪ app/gen/harness/llm/v1/providers_pb.ts (5) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/remote/connect.ts (1) · import ↓
├─ ↪ app/lib/schedule/types.ts (9) · type
├─ ↪ app/lib/session/attachments.ts (13) · import
├─ ↪ app/lib/session/computer.ts (6) · import
├─ ↪ app/lib/session/context.ts (7) · import
├─ ↪ app/lib/session/protocol/backgroundReason.ts (3) · import
├─ ↪ app/lib/session/slashCommands.ts (10) · type
├─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/sidechat/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/sidechat_pb.ts (2) · type
│  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/lib/sidechat/types.ts (5) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/speech/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/speech_pb.ts (2) · type
│  ├─ ↪ app/gen/harness/speech/v1/speech_pb.ts (2) · import
│  ├─ ↪ app/lib/speech/types.ts (10) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ app/lib/ssh/index.ts (7) · import
├─ app/lib/terminal/connect.ts (2) · import
│  ├─ ◆ @connectrpc/connect (31) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/terminal_pb.ts (4) · type
│  ├─ ↪ app/lib/terminal/connection.ts (6) · import
│  ├─ ↪ app/lib/terminal/types.ts (6) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/usage/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ app/gen/harness/llm/v1/usage_pb.ts (1) · import
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/lib/usage/types.ts (9) · import+type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/users/connect.ts (2) · import
│  ├─ ◆ @connectrpc/connect (31) · import
│  ├─ ↪ app/gen/harness/auth/v1/admin_pb.ts (5) · import
│  ├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (7) · import
│  ├─ ↪ app/lib/session/protocol/permissionMode.ts (5) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/lib/users/types.ts (17) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/lib/vcs/connect.ts (1) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ app/gen/harness/vcs/v1/vcs_pb.ts (1) · import
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  └─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import+type
│  ├─ ↪ app/lib/vcs/types.ts (9) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ modules/rpc/runtime/localModels.ts (7) · import
└─ ↪ modules/rpc/runtime/types.ts (35) · type
```

</details>

<details>
<summary>app/lib/enterprise/connect.ts · 44 edges</summary>

```text
app/lib/enterprise/connect.ts
├─ ◆ @connectrpc/connect (31) · type
├─ app/gen/harness/auth/v1/admin_pb.ts (5) · type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import+type
│  ├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (7) · import+type
│  └─ app/gen/harness/auth/v1/limits_policy_pb.ts (1) · import+type
│     ├─ ◆ @bufbuild/protobuf (107) · type
│     ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│     └─ ↪ app/gen/harness/llm/v1/limits_pb.ts (3) · import+type
├─ app/gen/harness/auth/v1/audit_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ app/gen/harness/auth/v1/auth_pb.ts (7) · import
├─ app/gen/harness/auth/v1/billing_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/auth/v1/auth_pb.ts (7) · import+type
├─ app/gen/harness/auth/v1/decision_log_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/auth/v1/directory_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/auth/v1/admin_pb.ts (5) · import+type
│  └─ ↪ app/gen/harness/auth/v1/auth_pb.ts (7) · import+type
├─ app/gen/harness/auth/v1/managed_policy_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/auth/v1/mfa_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/auth/v1/auth_pb.ts (7) · import+type
├─ app/gen/harness/auth/v1/roles_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/auth/v1/sso_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/auth/v1/admin_pb.ts (5) · import+type
├─ ↪ app/lib/enterprise/types.ts (21) · type
├─ ↪ app/lib/users/connect.ts (2) · import
├─ ↪ app/lib/users/types.ts (17) · type
└─ ↪ modules/rpc/runtime/client.ts (29) · import
```

</details>

<details>
<summary>app/lib/hosts/connect.ts · 16 edges</summary>

```text
app/lib/hosts/connect.ts
├─ ◆ @connectrpc/connect (31) · type
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import
├─ app/gen/harness/relay/v1/hosts_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import+type
│  ├─ app/gen/harness/agent/v1/auto_fix_pb.ts (2) · import+type
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import+type
├─ ↪ app/lib/hosts/types.ts (21) · import
├─ ↪ app/lib/session/protocol/permissionMode.ts (5) · import
├─ ↪ app/lib/session/protocol/status.ts (3) · import
├─ ↪ app/lib/session/types.ts (159) · type
└─ ↪ modules/rpc/runtime/client.ts (29) · import
```

</details>

<details>
<summary>app/lib/remote/connect.ts · 29 edges</summary>

```text
app/lib/remote/connect.ts
├─ ◆ @connectrpc/connect (31) · type
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
├─ app/gen/harness/chat/v1/chat_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/relay/v1/relay_pb.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/auto_fix_pb.ts (2) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/device_settings_pb.ts (2) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (8) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/session_diff_pb.ts (3) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/session_links_pb.ts (4) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (9) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/workflows_pb.ts (4) · import+type
│  ├─ ↪ app/gen/harness/common/v1/errors_pb.ts (2) · import+type
│  ├─ app/gen/harness/relay/v1/inbox_pb.ts (1) · import+type
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  ├─ ↪ app/gen/harness/agent/v1/inbox_pb.ts (4) · import+type
│  │  └─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (8) · import+type
│  └─ app/gen/harness/relay/v1/workflows_pb.ts (1) · import+type
│     ├─ ◆ @bufbuild/protobuf (107) · type
│     ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│     └─ ↪ app/gen/harness/agent/v1/workflows_pb.ts (4) · import+type
├─ ↪ app/lib/remote/types.ts (12) · type
└─ ↪ modules/rpc/runtime/client.ts (29) · import
```

</details>

<details>
<summary>modules/rpc/runtime/mock.ts · 120 edges</summary>

```text
modules/rpc/runtime/mock.ts
├─ ◆ @bufbuild/protobuf (107) · import
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
├─ ↪ app/gen/harness/agent/v1/computer_use_pb.ts (6) · import
├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (9) · import
├─ ↪ app/gen/harness/agent/v1/worktree_setup_pb.ts (4) · import
├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · type
├─ app/lib/account/mock.ts (1) · import
│  └─ ↪ app/lib/account/types.ts (8) · import+type
├─ app/lib/acp/mock.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
│  └─ ↪ app/lib/acp/types.ts (6) · type
├─ app/lib/browser/mock.ts (2) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · import
│  ├─ ↪ app/lib/browser/connection.ts (8) · import
│  └─ ↪ app/lib/browser/types.ts (10) · import
├─ ↪ app/lib/doctor.ts (4) · type
├─ app/lib/enterprise/mock.ts (1) · import
│  ├─ ↪ app/lib/enterprise/types.ts (21) · import+type
│  └─ ↪ app/lib/users/types.ts (17) · type
├─ app/lib/environment/mock.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
│  ├─ app/lib/environment/dotenv.ts (2) · import
│  │  └─ ↪ app/lib/environment/types.ts (7) · type
│  └─ ↪ app/lib/environment/types.ts (7) · import
├─ app/lib/extensions/mock.ts (1) · import ↓
├─ app/lib/files/mock.ts (2) · import
│  ├─ ↪ app/lib/files/sessionDiff.ts (10) · type
│  ├─ ↪ app/lib/files/tree.ts (10) · import
│  ├─ ↪ app/lib/files/types.ts (9) · import+type
│  ├─ ↪ app/utils/tools.ts (17) · import
│  └─ ◆ diff (2) · import
├─ ↪ app/lib/files/sessionDiff.ts (10) · import
├─ app/lib/hosts/mock.ts (1) · import
│  └─ ↪ app/lib/hosts/types.ts (21) · import
├─ app/lib/images/mock.ts (1) · import
│  └─ ↪ app/lib/images/types.ts (8) · type
├─ app/lib/import/mock.ts (1) · import
│  ├─ ↪ app/lib/import/claudeCode.ts (6) · type
│  └─ ↪ app/lib/import/types.ts (11) · type
├─ ↪ app/lib/import/project.ts (6) · import
├─ app/lib/import/sourcesMock.ts (1) · import
│  ├─ ↪ app/lib/import/sources.ts (5) · type
│  ├─ ↪ app/lib/import/types.ts (11) · type
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ app/lib/inbox/mock.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/gen/harness/agent/v1/inbox_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (8) · import
│  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · import
│  └─ ↪ app/lib/inbox/types.ts (8) · import
├─ app/lib/issues/mock.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/gen/harness/agent/v1/trackers_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/library/v1/boards_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/library/v1/knowledge_connections_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/library/v1/projects_pb.ts (4) · import
│  ├─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (7) · import
│  └─ ↪ app/lib/issues/types.ts (27) · import
├─ app/lib/library/mock.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/gen/harness/agent/v1/library_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/common/v1/object_pb.ts (6) · import
│  ├─ ↪ app/gen/harness/library/v1/artifacts_pb.ts (3) · import
│  ├─ ↪ app/gen/harness/library/v1/knowledge_pb.ts (4) · import
│  ├─ ↪ app/lib/library/types.ts (21) · import
│  └─ app/lib/mockPreview.ts (1) · import
├─ app/lib/limits/mock.ts (1) · import
│  └─ ↪ app/lib/limits/types.ts (6) · import+type
├─ app/lib/mcp/mock.ts (2) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/gen/harness/agent/v1/mcp_pb.ts (5) · import
│  ├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (7) · import
│  └─ ↪ app/lib/mcp/types.ts (12) · import
├─ app/lib/plugins/mock.ts (2) · import
│  ├─ app/lib/plugins/mockPane.ts (1) · import
│  └─ ↪ app/lib/plugins/types.ts (16) · type
├─ app/lib/providers/mock.ts (1) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · import+type
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/remote/mock.ts (1) · import
│  └─ ↪ app/lib/remote/types.ts (12) · type
├─ app/lib/schedule/mock.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/gen/harness/agent/v1/schedules_pb.ts (3) · import
│  └─ ↪ app/lib/schedule/types.ts (9) · import
├─ ↪ app/lib/session/attachments.ts (13) · type
├─ ↪ app/lib/session/context.ts (7) · import
├─ ↪ app/lib/session/protocol/backgroundReason.ts (3) · import
├─ ↪ app/lib/session/protocol/permissionMode.ts (5) · import
├─ ↪ app/lib/session/protocol/usageLimit.ts (3) · import
├─ ↪ app/lib/session/slashCommands.ts (10) · type
├─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/sidechat/mock.ts (1) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ app/lib/sidechat/types.ts (5) · type
├─ app/lib/speech/mock.ts (1) · import
│  └─ ↪ app/lib/speech/types.ts (10) · import+type
├─ ↪ app/lib/ssh/index.ts (7) · import
├─ app/lib/terminal/mock.ts (2) · import
│  ├─ ↪ app/lib/terminal/connection.ts (6) · import
│  └─ ↪ app/lib/terminal/types.ts (6) · type
├─ app/lib/usage/mock.ts (1) · import
│  └─ ↪ app/lib/usage/types.ts (9) · import+type
├─ app/lib/users/mock.ts (1) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ app/lib/users/types.ts (17) · import+type
├─ app/lib/vcs/mock.ts (1) · import
│  └─ ↪ app/lib/vcs/types.ts (9) · type
├─ ↪ app/utils/tools.ts (17) · import
├─ ↪ modules/rpc/runtime/events.ts (2) · import
├─ ↪ modules/rpc/runtime/localModels.ts (7) · type
├─ modules/rpc/runtime/mockShell.ts (1) · import
├─ modules/rpc/runtime/mockSlash.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (9) · import
│  └─ ↪ app/lib/session/slashCommands.ts (10) · type
├─ ↪ modules/rpc/runtime/scenario.ts (2) · import
└─ ↪ modules/rpc/runtime/types.ts (35) · type
```

</details>

<details>
<summary>app/lib/extensions/mock.ts · 12 edges</summary>

```text
app/lib/extensions/mock.ts
├─ ◆ @bufbuild/protobuf (107) · import
├─ ↪ app/gen/harness/agent/v1/extensions_pb.ts (4) · import
├─ ↪ app/gen/harness/agent/v1/mcp_pb.ts (5) · import
├─ ↪ app/gen/harness/agent/v1/plugins_pb.ts (3) · import
├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (9) · import
├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (7) · import
├─ ↪ app/gen/harness/skills/v1/search_pb.ts (4) · type
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ ↪ app/lib/mcp/mock.ts (2) · type
├─ ↪ app/lib/plugins/mock.ts (2) · type
├─ ↪ app/lib/plugins/types.ts (16) · type
└─ ↪ app/lib/session/slashCommands.ts (10) · type
```

</details>

<details>
<summary>app/lib/session/list.ts · 26 edges</summary>

```text
app/lib/session/list.ts
├─ ↪ app/lib/session/lifecycle.ts (11) · import
├─ ↪ app/lib/session/metadata.ts (2) · import
├─ app/lib/session/protocol/status.ts (3) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/reducer.ts (8) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ modules/rpc/runtime/scenario.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/hooks_pb.ts (5) · import
│  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · import
│  ├─ modules/rpc/runtime/events.ts (2) · import
│  │  ├─ ◆ @bufbuild/protobuf (107) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import+type
│  │  ├─ ↪ app/gen/harness/agent/v1/computer_use_pb.ts (6) · type
│  │  ├─ ↪ app/gen/harness/agent/v1/hooks_pb.ts (5) · type
│  │  ├─ ↪ app/gen/harness/agent/v1/shell_pb.ts (3) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · type
│  │  ├─ ↪ app/gen/harness/agent/v1/worktree_setup_pb.ts (4) · type
│  │  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import
│  │  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  │  ├─ ↪ app/lib/session/protocol/usageLimit.ts (3) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  └─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ↪ modules/rpc/runtime/types.ts (35) · type
└─ ↪ modules/rpc/runtime/types.ts (35) · type
```

</details>

<details>
<summary>app/lib/session/options.ts · 16 edges</summary>

```text
app/lib/session/options.ts
├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · import
├─ app/lib/acp/types.ts (6) · type
│  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import+type
│  └─ ↪ app/gen/harness/agent/v1/terminal_pb.ts (4) · type
├─ app/lib/session/catalog.ts (5) · type
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/lifecycle.ts (11) · import
├─ app/lib/session/protocol/permissionMode.ts (5) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ app/lib/session/protocol/names.ts (3) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/utils/composer.ts (29) · import
└─ ↪ modules/rpc/runtime/index.ts (2) · type
```

</details>

<details>
<summary>app/lib/session/reducer.ts · 50 edges</summary>

```text
app/lib/session/reducer.ts
├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import+type
├─ ↪ app/gen/harness/agent/v1/ide_pb.ts (2) · import
├─ ↪ app/gen/harness/agent/v1/real_browser_pb.ts (3) · import
├─ ↪ app/gen/harness/agent/v1/session_links_pb.ts (4) · import
├─ ↪ app/gen/harness/agent/v1/shell_pb.ts (3) · import+type
├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · import
├─ ↪ app/gen/harness/agent/v1/workflows_pb.ts (4) · import
├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · type
├─ ↪ app/lib/browser/state.ts (8) · import
├─ ↪ app/lib/session/attachments.ts (13) · import
├─ app/lib/session/computer.ts (6) · import
│  ├─ ↪ app/gen/harness/agent/v1/computer_use_pb.ts (6) · import+type
│  ├─ ↪ app/gen/harness/common/v1/object_pb.ts (6) · type
│  ├─ ↪ app/gen/harness/llm/v1/content_pb.ts (16) · type
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/lib/session/objects.ts (10) · type
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/session/demo.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/demo_recording_pb.ts (2) · type
│  ├─ ↪ app/lib/session/computer.ts (6) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/links.ts (6) · import
├─ app/lib/session/protocol/backgroundReason.ts (3) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/lib/session/protocol/names.ts (3) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/protocol/permissionMode.ts (5) · import
├─ ↪ app/lib/session/protocol/status.ts (3) · import
├─ app/lib/session/protocol/usageLimit.ts (3) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/lib/session/protocol/names.ts (3) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/session/question.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import+type
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/teamwork.ts (4) · import
├─ app/lib/session/transcript/assistant.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
│  ├─ ↪ app/lib/session/transcript/items.ts (2) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/session/transcript/items.ts (2) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/session/transcript/runs.ts (1) · import
│  ├─ ↪ app/gen/harness/agent/v1/hooks_pb.ts (5) · import
│  ├─ ↪ app/gen/harness/agent/v1/worktree_setup_pb.ts (4) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/turnState.ts (8) · import
├─ ↪ app/lib/session/types.ts (159) · type
└─ ↪ modules/locales/runtime.ts (315) · import
```

</details>

<details>
<summary>app/lib/session/subscription.ts · 11 edges</summary>

```text
app/lib/session/subscription.ts
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
├─ ↪ app/lib/session/lifecycle.ts (11) · import
├─ app/lib/session/pacing.ts (1) · import
├─ ↪ app/lib/session/reducer.ts (8) · import
├─ app/lib/session/replay.ts (1) · import
│  ├─ ↪ app/lib/session/reducer.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/types.ts (159) · type
└─ ↪ modules/rpc/runtime/types.ts (35) · type
```

</details>

<details>
<summary>app/components/prose/ProseA.vue · 19 edges</summary>

```text
app/components/prose/ProseA.vue
└─ app/composables/session/useSessionLinks.ts (3) · auto
   ├─ app/composables/panes/usePanes.ts (25) · auto
   │  ├─ ↪ app/composables/panes/usePaneFullscreen.ts (2) · import
   │  ├─ ↪ app/lib/panes/registry.ts (11) · type
   │  ├─ ↪ app/lib/panes/storage.ts (2) · import
   │  ├─ ↪ app/stores/session.store.ts (91) · auto
   │  ├─ ↪ modules/platform/desktop.ts (29) · import
   │  └─ ◆ vue (211) · import
   ├─ app/stores/browser.store.ts (6) · import
   │  ├─ ↪ app/lib/operations.ts (22) · import
   │  ├─ app/lib/session/client.ts (29) · import
   │  │  ├─ ↪ app/lib/sharedRead.ts (8) · import
   │  │  ├─ ↪ app/stores/connection.store.ts (71) · import
   │  │  ├─ ↪ app/stores/session.store.ts (91) · import
   │  │  └─ ◆ vue (211) · import
   │  └─ ◆ pinia (48) · import
   ├─ ↪ app/stores/connection.store.ts (71) · import
   ├─ ↪ app/stores/session.store.ts (91) · auto
   └─ ↪ modules/platform/desktop.ts (29) · import
```

</details>

<details>
<summary>app/components/prose/ProseImg.vue · 18 edges</summary>

```text
app/components/prose/ProseImg.vue
├─ app/lib/files/preview.ts (5) · import
├─ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ app/stores/markdown.store.ts (1) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ app/stores/files.store.ts (8) · import
│  │  ├─ app/lib/files/sessionDiff.ts (10) · type
│  │  │  └─ ↪ app/utils/tools.ts (17) · type
│  │  ├─ ↪ app/lib/operations.ts (22) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ modules/ui/utils/icons.ts (29) · import
└─ ◆ vue (211) · type
```

</details>

<details>
<summary>app/components/prose/ProsePre.vue · 29 edges</summary>

```text
app/components/prose/ProsePre.vue
├─ app/composables/platform/useCopyText.ts (17) · import
│  ├─ ◆ @nuxt/ui (2) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ◆ vue (211) · import
├─ app/lib/error.ts (68) · import
├─ app/lib/session/types.ts (159) · type
│  ├─ app/gen/harness/agent/v1/acp_pb.ts (10) · type
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  └─ ↪ app/gen/harness/agent/v1/terminal_pb.ts (4) · import+type
│  ├─ app/gen/harness/agent/v1/project_runs_pb.ts (8) · type
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  │  └─ ↪ app/gen/harness/agent/v1/teamwork_pb.ts (4) · import+type
│  ├─ app/lib/browser/state.ts (8) · type
│  │  └─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · import+type
│  ├─ app/lib/session/objects.ts (10) · type
│  ├─ app/lib/session/slashCommands.ts (10) · type
│  │  ├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (9) · import
│  │  ├─ app/lib/files/tree.ts (10) · import
│  │  │  └─ ↪ app/lib/files/types.ts (9) · type
│  │  └─ ↪ app/lib/menu.ts (14) · type
│  └─ app/lib/session/teamwork.ts (4) · type
│     └─ ↪ app/gen/harness/agent/v1/teamwork_pb.ts (4) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ app/utils/format.ts (22) · auto
├─ app/utils/highlight.ts (8) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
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
   └─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
```

</details>

<details>
<summary>app/components/artifacts/Page.vue · 28 edges</summary>

```text
app/components/artifacts/Page.vue
├─ app/components/artifacts/Preset.vue (1) · view
│  ├─ ↪ app/lib/library/presets.ts (2) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/artifacts/Viewer.vue (2) · view ↓
├─ app/components/browser/Pane.vue (2) · view ↓
├─ app/components/page/Shell.vue (6) · view
├─ app/composables/artifacts/useArtifactCatalog.ts (1) · import ↓
├─ app/composables/navigation/useArtifactOpen.ts (2) · auto
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  ├─ ↪ app/stores/browser.store.ts (6) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/library.store.ts (8) · import
│  └─ ↪ app/stores/session.store.ts (91) · auto
├─ app/composables/navigation/useSearch.ts (3) · auto
├─ ↪ app/composables/panes/usePanes.ts (25) · auto
├─ app/lib/library/presets.ts (2) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ app/lib/library/types.ts (21) · import ↓
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
└─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
```

</details>

<details>
<summary>app/components/artifacts/Viewer.vue · 26 edges</summary>

```text
app/components/artifacts/Viewer.vue
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ app/composables/artifacts/useArtifactViewer.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/lib/download.ts (4) · import
│  ├─ ↪ app/lib/files/preview.ts (5) · import
│  ├─ ↪ app/lib/library/types.ts (21) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/library.store.ts (8) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/platform/useCopyText.ts (17) · import
├─ ↪ app/lib/library/types.ts (21) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ modules/ui/components/layout/panel/Panel.vue (12) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · import
│  └─ ↪ modules/ui/types.ts (31) · type
└─ ↪ modules/ui/types.ts (31) · type
```

</details>

<details>
<summary>app/components/browser/Pane.vue · 54 edges</summary>

```text
app/components/browser/Pane.vue
├─ app/components/browser/PreviewBar.vue (1) · view
│  ├─ app/composables/browser/usePreviewServers.ts (1) · import
│  │  ├─ ↪ app/lib/browser/types.ts (10) · type
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/stores/browser.store.ts (6) · import
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/browser/types.ts (10) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ app/composables/browser/useSessionBrowser.ts (1) · import
│  ├─ app/composables/browser/useBrowserStream.ts (1) · import
│  │  ├─ app/composables/browser/useBrowserNavigation.ts (1) · import
│  │  │  ├─ ↪ app/lib/browser/connection.ts (8) · type
│  │  │  ├─ ↪ app/lib/browser/state.ts (8) · type
│  │  │  └─ ◆ vue (211) · import
│  │  ├─ app/composables/browser/useBrowserSurface.ts (1) · import
│  │  │  ├─ app/composables/browser/useBrowserViewport.ts (1) · import
│  │  │  │  ├─ ↪ app/lib/browser/connection.ts (8) · type
│  │  │  │  ├─ ↪ app/lib/browser/state.ts (8) · type
│  │  │  │  ├─ ↪ app/lib/browser/types.ts (10) · type
│  │  │  │  └─ ◆ vue (211) · import
│  │  │  ├─ ↪ app/lib/browser/connection.ts (8) · type
│  │  │  ├─ ↪ app/lib/browser/state.ts (8) · import
│  │  │  └─ ◆ vue (211) · import
│  │  ├─ ↪ app/lib/browser/connection.ts (8) · type
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/stores/browser.store.ts (6) · import
│  │  ├─ ↪ app/stores/session.store.ts (91) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/browser/types.ts (10) · type
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/browser.store.ts (6) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/panes/usePanes.ts (25) · import
├─ ↪ app/composables/platform/useCopyText.ts (17) · import
├─ ↪ app/lib/browser/state.ts (8) · type
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/brand/mark/Mark.vue (3) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
└─ ↪ modules/ui/types.ts (31) · type
```

</details>

<details>
<summary>app/composables/artifacts/useArtifactCatalog.ts · 12 edges</summary>

```text
app/composables/artifacts/useArtifactCatalog.ts
├─ app/composables/artifacts/useArtifactList.ts (2) · import
│  ├─ ↪ app/lib/library/types.ts (21) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/library.store.ts (8) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/library/types.ts (21) · import
├─ ↪ app/stores/connection.store.ts (71) · import
├─ app/stores/library.store.ts (8) · import
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  └─ ◆ pinia (48) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/lib/library/types.ts · 16 edges</summary>

```text
app/lib/library/types.ts
├─ app/gen/harness/agent/v1/library_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/common/v1/scope_pb.ts (4) · import
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ app/gen/harness/library/v1/artifacts_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/common/v1/object_pb.ts (6) · import+type
├─ app/gen/harness/library/v1/knowledge_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/common/v1/scope_pb.ts (4) · import+type
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ modules/locales/runtime.ts (315) · import
└─ ↪ modules/ui/utils/icons.ts (29) · type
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
<summary>app/components/transcript/Attempts.vue · 14 edges</summary>

```text
app/components/transcript/Attempts.vue
├─ app/components/diff/Pane.vue (2) · view ↓
├─ app/composables/hosts/useHostWork.ts (5) · auto
├─ ↪ app/lib/error.ts (68) · import
├─ app/lib/hosts/types.ts (21) · import+type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ app/stores/hosts.store.ts (10) · auto
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  └─ ◆ pinia (48) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
```

</details>

<details>
<summary>app/components/diff/Pane.vue · 92 edges</summary>

```text
app/components/diff/Pane.vue
├─ app/components/diff/Comparison.vue (1) · view
│  ├─ ↪ app/lib/files/sessionDiff.ts (10) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/files.store.ts (8) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
│  ├─ ◆ virtua/vue (7) · import
│  └─ ◆ vue (211) · import
├─ app/components/diff/FileHeader.vue (1) · view
│  ├─ app/composables/files/useFileCommands.ts (3) · import
│  │  ├─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  │  └─ ↪ modules/platform/desktop.ts (29) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (17) · import
│  ├─ app/lib/files/diff.ts (4) · import
│  │  ├─ ↪ app/lib/files/sessionDiff.ts (10) · type
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  └─ ↪ app/utils/tools.ts (17) · import
│  ├─ ↪ app/utils/tools.ts (17) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
│  └─ ◆ vue (211) · import
├─ app/components/diff/View.vue (2) · view
│  ├─ app/components/diff/Draft.vue (1) · view
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  │  ├─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
│  │  └─ ◆ vue (211) · import
│  ├─ app/components/diff/Thread.vue (1) · view
│  │  ├─ ↪ app/lib/review.ts (5) · type
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  │  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  │  └─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
│  ├─ app/composables/review/useDiffComments.ts (1) · import
│  │  ├─ ↪ app/lib/files/patch.ts (2) · type
│  │  ├─ ↪ app/lib/review.ts (5) · type
│  │  ├─ app/utils/diffAnchor.ts (2) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/files/diff.mode.ts (3) · import
│  ├─ app/lib/files/patch.ts (2) · import
│  │  ├─ ↪ app/utils/diffAnchor.ts (2) · type
│  │  └─ ↪ app/utils/tools.ts (17) · type
│  ├─ app/lib/review.ts (5) · type
│  ├─ ↪ app/utils/tools.ts (17) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
├─ ↪ app/composables/panes/useShow.ts (9) · auto
├─ app/composables/review/useDiffReview.ts (1) · import
│  ├─ app/lib/files/threads.ts (1) · import
│  │  ├─ ↪ app/lib/files/diff.ts (4) · import
│  │  ├─ ↪ app/lib/review.ts (5) · type
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  └─ ↪ app/utils/review.ts (3) · import
│  ├─ ↪ app/lib/review.ts (5) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  └─ ◆ vue (211) · import
├─ app/composables/review/useSessionDiff.ts (1) · import
│  ├─ app/composables/review/useDiffFiles.ts (1) · import
│  │  ├─ ↪ app/lib/files/diff.ts (4) · import
│  │  ├─ ↪ app/lib/files/sessionDiff.ts (10) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/files.store.ts (8) · import
│  │  ├─ ↪ app/utils/tools.ts (17) · type
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/files/diff.ts (4) · import
│  ├─ ↪ app/lib/files/sessionDiff.ts (10) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/files.store.ts (8) · import
│  └─ ◆ vue (211) · import
├─ app/composables/settings/useViewChoice.ts (2) · import
│  ├─ ↪ app/lib/files/diff.mode.ts (3) · import
│  └─ ◆ vue (211) · import
├─ app/lib/files/diff.mode.ts (3) · import
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
├─ ↪ modules/ui/types.ts (31) · type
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
<summary>app/components/extensions/Page.vue · 37 edges</summary>

```text
app/components/extensions/Page.vue
├─ app/components/extensions/Add.vue (1) · view ↓
├─ app/components/extensions/ConnectorTable.vue (1) · view ↓
├─ app/components/extensions/Detail.vue (1) · view ↓
├─ app/components/extensions/Discover.vue (1) · view ↓
├─ app/components/extensions/ProjectRow.vue (1) · view
│  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/extensions/Toolbar.vue (1) · view ↓
├─ app/components/extensions/YoursPlugins.vue (1) · view ↓
├─ app/components/extensions/YoursSkills.vue (1) · view ↓
├─ ↪ app/components/page/Shell.vue (6) · view
├─ app/composables/extensions/useExtensionCatalog.ts (1) · import ↓
├─ app/composables/extensions/useExtensionFolder.ts (3) · import
│  ├─ app/composables/platform/useFolderPicker.ts (5) · import
│  │  ├─ ↪ modules/platform/desktop.ts (29) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/menu.ts (14) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
├─ ↪ app/lib/error.ts (68) · import
├─ app/lib/extensions/types.ts (26) · type ↓
├─ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (9) · import
│  ├─ app/gen/harness/skills/v1/search_pb.ts (4) · type
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/lib/extensions/types.ts (26) · import
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ app/stores/extensions.store.ts (18) · auto ↓
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ ◆ pinia (48) · import
```

</details>

<details>
<summary>app/components/extensions/Add.vue · 30 edges</summary>

```text
app/components/extensions/Add.vue
├─ app/components/extensions/McpForm.vue (2) · view
│  ├─ app/composables/extensions/useConnectorForm.ts (1) · import
│  │  ├─ app/composables/extensions/useConnectorChanges.ts (2) · import
│  │  │  ├─ ↪ app/composables/connections/useConnectionActions.ts (8) · import
│  │  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  │  └─ ◆ vue (211) · import
│  │  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  │  ├─ ↪ app/lib/mcp/types.ts (12) · import
│  │  ├─ ↪ app/stores/extensions.store.ts (18) · auto
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  ├─ ↪ app/lib/mcp/types.ts (12) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
│  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · view
├─ app/components/extensions/Sheet.vue (2) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ ↪ app/stores/extensions.store.ts (18) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ ↪ modules/ui/components/form/input/Input.vue (57) · view
```

</details>

<details>
<summary>app/components/extensions/ConnectorTable.vue · 15 edges</summary>

```text
app/components/extensions/ConnectorTable.vue
├─ app/components/page/RowMenu.vue (4) · view
│  ├─ app/composables/navigation/useRowMenuAction.ts (3) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/lib/menu.ts (14) · type
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ◆ vue (211) · type
│  ├─ ↪ app/lib/menu.ts (14) · type
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
│  └─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ ↪ app/lib/menu.ts (14) · type
├─ ↪ app/stores/extensions.store.ts (18) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/extensions/Detail.vue · 71 edges</summary>

```text
app/components/extensions/Detail.vue
├─ app/components/extensions/Audits.vue (1) · view
│  ├─ ↪ app/gen/harness/skills/v1/search_pb.ts (4) · type
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ app/components/extensions/Contents.vue (1) · view
│  ├─ ↪ app/components/extensions/Facts.vue (2) · import
│  ├─ app/composables/extensions/useExtensionFacts.ts (3) · type
│  │  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  │  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  │  ├─ ↪ app/lib/session/slashCommands.ts (10) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/plugins/types.ts (16) · import
│  └─ ↪ modules/locales/runtime.ts (315) · auto
├─ app/components/extensions/Facts.vue (2) · import
│  ├─ ↪ app/composables/extensions/useExtensionFacts.ts (3) · type
│  └─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
├─ ↪ app/components/extensions/McpForm.vue (2) · view
├─ app/components/extensions/McpServer.vue (1) · view
│  ├─ app/composables/extensions/useConnectorServer.ts (1) · import
│  │  ├─ ↪ app/composables/extensions/useConnectorChanges.ts (2) · import
│  │  ├─ app/composables/extensions/useConnectorSignIn.ts (1) · import
│  │  │  ├─ ↪ app/composables/connections/useConnectionActions.ts (8) · import
│  │  │  ├─ ↪ app/lib/mcp/types.ts (12) · import
│  │  │  ├─ ↪ app/lib/poll.ts (4) · import
│  │  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  │  ├─ ↪ app/stores/extensions.store.ts (18) · import
│  │  │  ├─ ↪ modules/platform/desktop.ts (29) · import
│  │  │  └─ ◆ vue (211) · import
│  │  ├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (7) · import
│  │  ├─ ↪ app/lib/mcp/types.ts (12) · import
│  │  ├─ ↪ app/stores/extensions.store.ts (18) · auto
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/mcp/types.ts (12) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ app/components/extensions/Section.vue (1) · import
├─ ↪ app/components/extensions/Sheet.vue (2) · view
├─ app/composables/extensions/useExtensionSheet.ts (1) · import
│  ├─ app/composables/extensions/useExtensionDetail.ts (2) · import
│  │  ├─ ↪ app/composables/extensions/useExtensionFacts.ts (3) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  │  ├─ ↪ app/lib/mcp/types.ts (12) · import
│  │  ├─ ↪ app/lib/plugins/types.ts (16) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/extensions.store.ts (18) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/extensions/usePluginActions.ts (2) · import
│  ├─ ↪ app/composables/extensions/useSkillActions.ts (2) · import
│  ├─ ↪ app/lib/extensions/commands.ts (5) · type
│  ├─ ↪ app/lib/extensions/types.ts (26) · import
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/lib/plugins/types.ts (16) · import
│  ├─ ↪ app/stores/extensions.store.ts (18) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ app/lib/plugins/types.ts (16) · import
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ modules/ui/components/layout/card/Card.vue (9) · view
   ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
   └─ ↪ modules/ui/utils/icons.ts (29) · type
```

</details>

<details>
<summary>app/components/extensions/Discover.vue · 15 edges</summary>

```text
app/components/extensions/Discover.vue
├─ app/components/extensions/Card.vue (1) · view
│  ├─ ↪ app/lib/extensions/types.ts (26) · import+type
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ ↪ app/stores/extensions.store.ts (18) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
└─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
```

</details>

<details>
<summary>app/components/extensions/Toolbar.vue · 10 edges</summary>

```text
app/components/extensions/Toolbar.vue
├─ ↪ app/components/page/RowMenu.vue (4) · view
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ ↪ app/lib/menu.ts (14) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
```

</details>

<details>
<summary>app/components/extensions/YoursPlugins.vue · 29 edges</summary>

```text
app/components/extensions/YoursPlugins.vue
├─ app/components/extensions/Group.vue (2) · view
├─ app/components/extensions/Row.vue (2) · view
│  ├─ ↪ app/components/page/RowMenu.vue (4) · view
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/lib/menu.ts (14) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ app/composables/extensions/usePluginActions.ts (2) · import
│  ├─ ↪ app/composables/extensions/useExtensionFolder.ts (3) · import
│  ├─ app/composables/extensions/useExtensionRemoval.ts (2) · import
│  │  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  │  ├─ ↪ app/stores/extensions.store.ts (18) · import
│  │  └─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ app/composables/extensions/usePluginPane.ts (4) · auto
│  ├─ ↪ app/lib/extensions/commands.ts (5) · import
│  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/lib/plugins/types.ts (16) · import
│  ├─ ↪ app/stores/extensions.store.ts (18) · import
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ app/lib/extensions/commands.ts (5) · import
│  ├─ ↪ app/lib/menu.ts (14) · type
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ ↪ app/lib/menu.ts (14) · type
├─ ↪ app/lib/plugins/types.ts (16) · import
└─ ↪ modules/locales/runtime.ts (315) · auto
```

</details>

<details>
<summary>app/components/extensions/YoursSkills.vue · 17 edges</summary>

```text
app/components/extensions/YoursSkills.vue
├─ ↪ app/components/extensions/Group.vue (2) · view
├─ ↪ app/components/extensions/Row.vue (2) · view
├─ app/composables/extensions/useSkillActions.ts (2) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/composables/extensions/useExtensionDetail.ts (2) · type
│  ├─ ↪ app/composables/extensions/useExtensionFolder.ts (3) · import
│  ├─ ↪ app/composables/extensions/useExtensionRemoval.ts (2) · import
│  ├─ ↪ app/gen/harness/agent/v1/extensions_pb.ts (4) · import
│  ├─ ↪ app/lib/extensions/commands.ts (5) · import
│  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  ├─ ↪ app/stores/extensions.store.ts (18) · import
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ ↪ app/lib/extensions/commands.ts (5) · import
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ ↪ app/lib/extensions/view.ts (14) · import
├─ ↪ app/lib/menu.ts (14) · type
└─ ↪ modules/locales/runtime.ts (315) · auto
```

</details>

<details>
<summary>app/composables/extensions/useExtensionCatalog.ts · 11 edges</summary>

```text
app/composables/extensions/useExtensionCatalog.ts
├─ app/composables/extensions/useExtensionFilters.ts (1) · import
│  ├─ ↪ app/lib/extensions/types.ts (26) · import
│  ├─ ↪ app/lib/extensions/view.ts (14) · import
│  ├─ ↪ app/stores/extensions.store.ts (18) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ ↪ app/stores/connection.store.ts (71) · import
├─ ↪ app/stores/extensions.store.ts (18) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/lib/extensions/types.ts · 11 edges</summary>

```text
app/lib/extensions/types.ts
├─ app/gen/harness/agent/v1/extensions_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/mcp_pb.ts (5) · import+type
│  ├─ app/gen/harness/agent/v1/plugins_pb.ts (3) · import+type
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/slash_commands_pb.ts (9) · import+type
│  ├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (7) · import+type
│  └─ ↪ app/gen/harness/skills/v1/search_pb.ts (4) · import+type
└─ ↪ app/lib/plugins/types.ts (16) · type
```

</details>

<details>
<summary>app/stores/extensions.store.ts · 25 edges</summary>

```text
app/stores/extensions.store.ts
├─ app/lib/extensions/discovery.ts (1) · import
│  ├─ ↪ app/lib/extensions/types.ts (26) · type
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/extensions/types.ts (26) · type
├─ app/lib/mcp/types.ts (12) · type
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/gen/harness/agent/v1/mcp_pb.ts (5) · import+type
│  ├─ ↪ app/gen/harness/mcp/v1/mcp_pb.ts (7) · import
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ ↪ app/lib/operations.ts (22) · import
├─ app/lib/plugins/connect.ts (3) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/plugins_pb.ts (3) · import
│  ├─ ↪ app/lib/plugins/types.ts (16) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ ↪ app/lib/plugins/types.ts (16) · type
├─ ↪ app/lib/session/client.ts (29) · import
├─ ↪ app/lib/session/slashCommands.ts (10) · type
├─ app/stores/environment.store.ts (9) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/lib/environment/types.ts (7) · type
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  └─ ◆ pinia (48) · import
├─ ◆ pinia (48) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/pages/inbox.vue · 36 edges</summary>

```text
app/pages/inbox.vue
├─ app/components/inbox/Page.vue (1) · view
│  ├─ ↪ app/components/page/Shell.vue (6) · view
│  ├─ app/composables/inbox/useInboxActions.ts (1) · import
│  │  ├─ ↪ app/composables/connections/useConnectionActions.ts (8) · import
│  │  ├─ ↪ app/lib/inbox/types.ts (8) · import
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/inbox.store.ts (2) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ◆ vue (211) · import
│  ├─ app/composables/session/useSessionNavigation.ts (7) · import
│  │  ├─ ↪ app/stores/session.store.ts (91) · auto
│  │  └─ ◆ vue (211) · import
│  ├─ app/lib/inbox/types.ts (8) · import
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  ├─ ↪ app/gen/harness/agent/v1/inbox_pb.ts (4) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (8) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · import
│  │  └─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ app/stores/inbox.store.ts (2) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ app/lib/inbox/subscription.ts (1) · import
│  │  │  ├─ ↪ app/lib/inbox/types.ts (8) · type
│  │  │  └─ app/lib/poll.ts (4) · import
│  │  ├─ ↪ app/lib/inbox/types.ts (8) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  ├─ ↪ app/lib/session/requests.ts (2) · import
│  │  ├─ ◆ pinia (48) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
│  ├─ ◆ pinia (48) · import
│  └─ ◆ virtua/vue (7) · import
└─ ↪ app/components/page/Frame.vue (6) · view
```

</details>

<details>
<summary>app/pages/index.vue · 64 edges</summary>

```text
app/pages/index.vue
├─ app/components/account/Cloud.vue (1) · view
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/app/Sidebar.vue (2) · view ↓
├─ app/components/composer/Frame.vue (1) · view ↓
├─ app/components/page/Header.vue (4) · view
│  ├─ app/composables/navigation/useSidebarControls.ts (2) · import
│  │  ├─ ↪ modules/platform/desktop.ts (29) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ app/components/pane/Host.vue (2) · view ↓
├─ app/components/pane/Layout.vue (1) · view
│  ├─ ↪ app/components/pane/Host.vue (2) · view
│  ├─ ↪ app/lib/panes/layout.ts (5) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ modules/ui/components/layout/split-handle/SplitHandle.vue (2) · view
│  └─ ◆ reka-ui (4) · import
├─ app/components/remote/Notice.vue (1) · view
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/session/Create.vue (1) · view ↓
├─ app/components/session/Header.vue (1) · view ↓
├─ app/components/transcript/Frame.vue (1) · view ↓
├─ app/composables/accessibility/useShortcuts.ts (2) · auto
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  ├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
│  ├─ ↪ app/lib/a11y/keyboard.ts (2) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  └─ ◆ vue (211) · import
├─ app/composables/composer/useSlashCommands.ts (4) · auto
│  ├─ ↪ app/composables/hosts/useHostWork.ts (5) · auto
│  ├─ app/gen/harness/agent/v1/slash_commands_pb.ts (9) · import
│  │  ├─ ◆ @bufbuild/protobuf (107) · type
│  │  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/lib/session/slashCommands.ts (10) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/extensions.store.ts (18) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  └─ ↪ app/utils/composer.ts (29) · type
├─ app/composables/panes/usePaneLayout.ts (2) · import ↓
├─ app/composables/panes/usePaneViewport.ts (1) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ ◆ vue (211) · import
├─ app/composables/panes/useShow.ts (9) · auto
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  ├─ ↪ app/lib/session/shown.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ app/utils/show.ts (3) · import
│  │  ├─ ↪ app/lib/panes/registry.ts (11) · type
│  │  └─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/platform/ide.ts (5) · import
├─ app/lib/panes/layout.ts (5) · import
│  └─ ↪ app/lib/panes/registry.ts (11) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ modules/ui/components/layout/split-handle/SplitHandle.vue (2) · view
│  └─ ◆ reka-ui (4) · import
└─ ◆ reka-ui (4) · import
```

</details>

<details>
<summary>app/components/app/Sidebar.vue · 34 edges</summary>

```text
app/components/app/Sidebar.vue
├─ app/components/account/Menu.vue (1) · view ↓
├─ app/components/session/GroupMenu.vue (1) · view ↓
├─ app/components/session/Menu.vue (1) · view ↓
├─ app/composables/navigation/useSidebarActions.ts (1) · import ↓
├─ ↪ app/composables/platform/useAppUpdate.ts (3) · auto
├─ app/composables/session/useSidebarSections.ts (1) · import
│  ├─ app/composables/settings/usePinnedKeys.ts (2) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/settings/useViewChoice.ts (2) · import
│  ├─ ↪ app/lib/session/tree.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ◆ vue (211) · import
├─ app/lib/session/statusMark.ts (1) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ app/lib/session/tree.ts (3) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ app/utils/format.ts (22) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
├─ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ modules/ui/components/overlay/menu/Menu.vue (16) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  ├─ ↪ modules/ui/utils/icons.ts (29) · type
│  ├─ ↪ modules/ui/utils/navigation.ts (5) · import
│  └─ ◆ vue (211) · import
└─ ↪ modules/ui/utils/icons.ts (29) · type
```

</details>

<details>
<summary>app/components/account/Menu.vue · 31 edges</summary>

```text
app/components/account/Menu.vue
├─ app/composables/account/useAccountSession.ts (3) · import
│  ├─ ↪ app/lib/account/recent.ts (2) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/stores/account.store.ts (6) · import
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
├─ app/lib/account/types.ts (8) · import
│  └─ ↪ app/lib/session/objects.ts (10) · import
├─ ↪ app/lib/error.ts (68) · import
├─ app/stores/account.store.ts (6) · auto
│  ├─ ↪ app/lib/account/types.ts (8) · type
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  ├─ ↪ app/lib/sharedRead.ts (8) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/stores/connection.store.ts (71) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ modules/ui/components/data/avatar/Avatar.vue (2) · view
│  └─ ↪ modules/ui/utils/avatarColor.ts (3) · import
├─ modules/ui/components/data/group-chip/GroupChip.vue (2) · view
│  └─ ↪ modules/ui/utils/avatarColor.ts (3) · import
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
└─ ◆ pinia (48) · import
```

</details>

<details>
<summary>app/components/session/GroupMenu.vue · 14 edges</summary>

```text
app/components/session/GroupMenu.vue
├─ app/components/session/RowMenu.vue (2) · view
│  ├─ ↪ app/composables/session/useSidebarMenu.ts (2) · import
│  ├─ app/composables/settings/useActionConfirmation.ts (8) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
│  └─ ◆ vue (211) · import
├─ app/lib/issues/folder.ts (2) · import
│  └─ ↪ app/lib/issues/types.ts (27) · type
├─ ↪ app/lib/issues/types.ts (27) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
```

</details>

<details>
<summary>app/components/session/Menu.vue · 19 edges</summary>

```text
app/components/session/Menu.vue
├─ ↪ app/components/session/RowMenu.vue (2) · view
├─ app/composables/session/useSidebarMenu.ts (2) · import
│  ├─ ↪ app/composables/hosts/useHostWork.ts (5) · auto
│  ├─ ↪ app/composables/navigation/useRowMenuAction.ts (3) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (17) · import
│  ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
│  ├─ ↪ app/lib/download.ts (4) · import
│  ├─ ↪ app/lib/library/types.ts (21) · import
│  ├─ ↪ app/lib/menu.ts (14) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/library.store.ts (8) · auto
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  ├─ ↪ modules/ui/utils/icons.ts (29) · type
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
```

</details>

<details>
<summary>app/composables/navigation/useSidebarActions.ts · 15 edges</summary>

```text
app/composables/navigation/useSidebarActions.ts
├─ app/composables/issues/useFolderProjects.ts (1) · import
│  ├─ ↪ app/lib/issues/folder.ts (2) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · type
│  ├─ ↪ app/stores/issues.store.ts (11) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/navigation/useSearch.ts (3) · auto
├─ ↪ app/composables/navigation/useSidebarControls.ts (2) · import
├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
├─ ↪ app/composables/settings/useSettingsModal.ts (8) · auto
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/connection.store.ts (71) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/components/composer/Frame.vue · 58 edges</summary>

```text
app/components/composer/Frame.vue
├─ app/components/composer/Box.vue (2) · view ↓
├─ app/components/composer/Computer.vue (1) · view ↓
├─ app/components/composer/Footer.vue (1) · type+view ↓
├─ app/components/composer/Recording.vue (1) · view ↓
├─ app/components/limits/Banner.vue (1) · view
│  ├─ ↪ app/lib/limits/format.ts (4) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/session/Delegate.vue (1) · view
│  ├─ ↪ app/gen/harness/agent/v1/project_runs_pb.ts (8) · import
│  ├─ ↪ app/gen/harness/agent/v1/teamwork_pb.ts (4) · import
│  ├─ ↪ app/lib/inbox/types.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/session/Goal.vue (1) · view
│  ├─ ↪ app/composables/hosts/useHostWork.ts (5) · auto
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/hosts/types.ts (21) · import
│  ├─ ↪ app/lib/session/teamwork.ts (4) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/hosts.store.ts (10) · auto
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ app/composables/composer/useComposerDraft.ts (1) · import
│  ├─ ↪ app/utils/composer.ts (29) · type
│  └─ ◆ vue (211) · import
├─ app/composables/composer/useComposerInput.ts (2) · import
│  ├─ app/composables/composer/useQuoteRequests.ts (3) · auto+import
│  │  └─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  ├─ ↪ app/utils/composer.ts (29) · type
│  └─ ◆ vue (211) · import
├─ app/composables/composer/useComposerSubmission.ts (1) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/composer/useSlashCommands.ts (4) · auto
├─ app/lib/session/context.ts (7) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/lib/session/catalog.ts (5) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ app/lib/session/turnState.ts (8) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ app/utils/composer.ts (29) · auto+type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/composer/Box.vue · 62 edges</summary>

```text
app/components/composer/Box.vue
├─ app/components/composer/AttachmentPreview.vue (1) · view
│  ├─ app/components/composer/AnnotationToolbar.vue (1) · type+view
│  │  ├─ app/components/composer/AnnotateGlyph.vue (1) · view
│  │  │  └─ ↪ app/lib/session/annotate.ts (3) · type
│  │  ├─ app/lib/session/annotate.ts (3) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  │  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
│  │  └─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
│  ├─ app/composables/composer/useAttachmentEditor.ts (1) · import
│  │  ├─ ↪ app/lib/files/preview.ts (5) · import
│  │  ├─ ↪ app/lib/session/annotate.ts (3) · import
│  │  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (7) · view
├─ app/components/composer/AttachmentThumb.vue (1) · view
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/utils/composer.ts (29) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ app/components/composer/Menus.vue (1) · view
│  ├─ ↪ app/utils/composer.ts (29) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/form/option/Option.vue (4) · view
│  └─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
├─ ↪ app/components/environment/DirectoryPicker.vue (5) · view
├─ app/composables/composer/useComposerDictation.ts (1) · import
│  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  ├─ app/composables/speech/useDictation.ts (1) · auto
│  │  ├─ ↪ app/lib/speech/types.ts (10) · import
│  │  ├─ ↪ app/stores/speech.store.ts (5) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ◆ vue (211) · import
├─ app/composables/composer/useComposerField.ts (1) · import
│  ├─ app/composables/composer/useComposerAttachments.ts (1) · import
│  │  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  │  ├─ ↪ app/utils/composer.ts (29) · import
│  │  └─ ◆ vue (211) · import
│  ├─ app/composables/composer/useComposerSuggestions.ts (1) · import
│  │  ├─ ↪ app/lib/session/slashCommands.ts (10) · import
│  │  ├─ ↪ app/utils/composer.ts (29) · type
│  │  ├─ ↪ modules/ui/utils/navigation.ts (5) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/utils/composer.ts (29) · type
│  └─ ◆ vue (211) · import
├─ app/composables/composer/useFolderMention.ts (1) · import
│  ├─ ↪ app/composables/platform/useFolderPicker.ts (5) · import
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ◆ vue (211) · type
├─ ↪ app/utils/composer.ts (29) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
```

</details>

<details>
<summary>app/components/composer/Computer.vue · 11 edges</summary>

```text
app/components/composer/Computer.vue
├─ ↪ app/lib/session/types.ts (159) · type
├─ app/stores/device.store.ts (13) · auto
│  ├─ ↪ app/lib/browser/types.ts (10) · type
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  ├─ ↪ app/stores/environment.store.ts (9) · import
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/composer/Footer.vue · 44 edges</summary>

```text
app/components/composer/Footer.vue
├─ app/components/composer/PluginStatusItems.vue (1) · view
│  ├─ ↪ app/composables/extensions/usePluginPane.ts (4) · auto
│  ├─ ↪ app/lib/plugins/types.ts (16) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/extensions.store.ts (18) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ app/components/composer/SessionControls.vue (2) · view
├─ app/components/context/Breakdown.vue (2) · view
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/session/context.ts (7) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/limits/Block.vue (1) · view
│  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  ├─ ↪ app/composables/settings/useProviderLimits.ts (2) · import
│  ├─ ↪ app/lib/limits/format.ts (4) · import
│  ├─ ↪ app/lib/limits/types.ts (6) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ modules/locales/runtime.ts (315) · auto
├─ app/composables/settings/useProviderLimits.ts (2) · import
│  ├─ ↪ app/lib/limits/types.ts (6) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ app/stores/limits.store.ts (2) · import
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  └─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ app/lib/acp/modelChoices.ts (4) · import
│  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
│  ├─ ↪ app/lib/session/catalog.ts (5) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ↪ modules/locales/runtime.ts (315) · import
├─ app/lib/limits/format.ts (4) · import
├─ ↪ app/lib/session/context.ts (7) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ app/utils/composer.ts (29) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
```

</details>

<details>
<summary>app/components/composer/Recording.vue · 13 edges</summary>

```text
app/components/composer/Recording.vue
├─ app/composables/composer/useDemoRecordingPicker.ts (2) · auto
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ app/lib/session/computer.ts (6) · import
├─ ↪ app/lib/session/demo.ts (2) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/device.store.ts (13) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/rpc/runtime/types.ts (35) · type
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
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
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  ├─ ↪ app/lib/plugins/types.ts (16) · type
│  ├─ ↪ app/stores/extensions.store.ts (18) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  └─ ↪ modules/ui/utils/icons.ts (29) · import
├─ app/composables/panes/usePaneFullscreen.ts (2) · auto
│  └─ ↪ app/lib/panes/registry.ts (11) · type
├─ ↪ app/composables/panes/usePaneLayout.ts (2) · auto
├─ ↪ app/composables/panes/usePanes.ts (25) · auto
├─ app/lib/a11y/keyboard.ts (2) · import
├─ app/lib/panes/registry.ts (11) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ app/lib/panes/views.ts (1) · import ↓
├─ ↪ app/lib/session/types.ts (159) · type
└─ modules/ui/types.ts (31) · type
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
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
│  ├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
│  └─ ↪ modules/ui/types.ts (31) · type
├─ ↪ app/lib/panes/registry.ts (11) · type
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/components/agents/Pane.vue · 30 edges</summary>

```text
app/components/agents/Pane.vue
├─ app/components/agents/History.vue (1) · import
│  ├─ app/components/agents/Transcript.vue (1) · view
│  │  ├─ ↪ app/components/markdown/Block.vue (11) · view
│  │  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · import
│  │  └─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ app/gen/harness/agent/v1/subagents_pb.ts (12) · type
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/tasks.store.ts (6) · auto
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ app/lib/panes/activity.ts (2) · import
├─ app/lib/session/activity.ts (4) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/tasks.store.ts (6) · auto
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ modules/ui/components/data/activity-panel/ActivityPanel.vue (2) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
│  ├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
│  ├─ ↪ modules/ui/types.ts (31) · type
│  ├─ ↪ modules/ui/utils/icons.ts (29) · type
│  └─ ◆ vue (211) · import
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/types.ts (31) · type
└─ ↪ modules/ui/utils/icons.ts (29) · type
```

</details>

<details>
<summary>app/components/artifacts/Pane.vue · 10 edges</summary>

```text
app/components/artifacts/Pane.vue
├─ ↪ app/components/artifacts/Viewer.vue (2) · view
├─ ↪ app/composables/artifacts/useArtifactList.ts (2) · import
├─ ↪ app/lib/library/types.ts (21) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/connection.store.ts (71) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
└─ ↪ modules/ui/types.ts (31) · type
```

</details>

<details>
<summary>app/components/details/Pane.vue · 91 edges</summary>

```text
app/components/details/Pane.vue
├─ app/components/details/Context.vue (1) · view
│  ├─ ↪ app/components/context/Breakdown.vue (2) · view
│  ├─ ↪ app/components/details/Section.vue (2) · view
│  ├─ ↪ app/lib/session/context.ts (7) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/details/Section.vue (2) · view
├─ app/components/diff/PullRequest.vue (1) · view
│  ├─ app/composables/review/usePullRequest.ts (1) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/stores/vcs.store.ts (6) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  │  ├─ ↪ modules/platform/desktop.ts (29) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
│  └─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ ↪ app/components/environment/DirectoryPicker.vue (5) · view
├─ ↪ app/components/environment/FolderMenu.vue (2) · view
├─ app/components/environment/Modal.vue (1) · view
│  ├─ ↪ app/components/environment/DirectoryPicker.vue (5) · view
│  ├─ app/composables/environment/useEnvironmentForm.ts (1) · import
│  │  ├─ ↪ app/composables/platform/useFolderPicker.ts (5) · import
│  │  ├─ ↪ app/lib/environment/dotenv.ts (2) · import
│  │  ├─ ↪ app/lib/environment/types.ts (7) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/environment.store.ts (9) · import
│  │  ├─ ↪ app/utils/format.ts (22) · import
│  │  ├─ ↪ modules/ui/types.ts (31) · type
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (7) · view
├─ ↪ app/components/page/RowMenu.vue (4) · view
├─ ↪ app/composables/panes/usePanes.ts (25) · auto
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ app/composables/session/useSessionDetails.ts (1) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ app/lib/session/details.ts (1) · import
│  │  ├─ ↪ app/lib/session/activity.ts (4) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/utils/format.ts (22) · import
│  │  ├─ ↪ app/utils/tools.ts (17) · import
│  │  └─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/stores/vcs.store.ts (6) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ app/composables/session/useSessionMenus.ts (1) · import
│  ├─ ↪ app/composables/platform/useCopyText.ts (17) · import
│  ├─ app/composables/session/useSessionDestinations.ts (1) · import
│  │  ├─ app/composables/environment/useRecentFolders.ts (2) · import
│  │  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
│  │  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  │  ├─ ↪ app/stores/environment.store.ts (9) · import
│  │  │  └─ ◆ vue (211) · import
│  │  ├─ ↪ app/lib/environment/types.ts (7) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/environment.store.ts (9) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/session/useWorkingFolder.ts (2) · import
│  ├─ app/composables/terminal/useTerminalRequests.ts (3) · import
│  │  └─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  ├─ ↪ app/lib/menu.ts (14) · type
│  ├─ ↪ app/lib/session/turnState.ts (8) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/utils/format.ts (22) · auto
├─ app/utils/pr.ts (1) · auto
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
└─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
```

</details>

<details>
<summary>app/components/files/Pane.vue · 84 edges</summary>

```text
app/components/files/Pane.vue
├─ ↪ app/components/environment/DirectoryPicker.vue (5) · view
├─ app/components/files/FileTree.vue (1) · view
│  ├─ ↪ app/lib/files/tree.ts (10) · import+type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/utils/icons.ts (29) · type
│  └─ ◆ virtua/vue (7) · import
├─ app/components/files/FileViewer.vue (1) · view
│  ├─ ↪ app/components/markdown/Block.vue (11) · view
│  ├─ ↪ app/lib/files/preview.ts (5) · import
│  ├─ ↪ app/lib/files/tree.ts (10) · import
│  ├─ ↪ app/lib/files/types.ts (9) · import+type
│  ├─ ↪ app/utils/highlight.ts (8) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
│  └─ ◆ virtua/vue (7) · import
├─ app/composables/files/useFileActions.ts (1) · import
│  ├─ ↪ app/composables/files/useFileCommands.ts (3) · import
│  ├─ ↪ app/composables/files/useFileWorkspace.ts (3) · type
│  ├─ ↪ app/composables/navigation/useRowMenuAction.ts (3) · import
│  ├─ ↪ app/composables/panes/useShow.ts (9) · type
│  ├─ ↪ app/composables/platform/useCopyText.ts (17) · import
│  ├─ ↪ app/composables/terminal/useTerminalRequests.ts (3) · import
│  ├─ ↪ app/lib/files/tree.ts (10) · import
│  ├─ ↪ app/lib/menu.ts (14) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ◆ vue (211) · import
├─ app/composables/files/useFileNavigation.ts (1) · import
│  ├─ ↪ app/composables/files/useFileWorkspace.ts (3) · type
│  ├─ ↪ app/composables/panes/useShow.ts (9) · type
│  ├─ ↪ app/lib/files/tree.ts (10) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ◆ vue (211) · import
├─ app/composables/files/useFileWorkspace.ts (3) · import
│  ├─ app/composables/files/useFileFilter.ts (1) · import
│  │  ├─ ↪ app/lib/files/tree.ts (10) · import
│  │  ├─ ↪ app/lib/files/types.ts (9) · type
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/files.store.ts (8) · import
│  │  └─ ◆ vue (211) · import
│  ├─ app/composables/files/useFileReads.ts (2) · import
│  │  ├─ ↪ app/lib/sharedRead.ts (8) · import
│  │  └─ ◆ vue (211) · import
│  ├─ app/composables/files/useFileTabs.ts (1) · import
│  │  ├─ ↪ app/composables/files/useFileReads.ts (2) · import
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/lib/files/tree.ts (10) · import
│  │  ├─ ↪ app/lib/files/types.ts (9) · type
│  │  ├─ ↪ app/stores/files.store.ts (8) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/files/tree.ts (10) · import
│  ├─ ↪ app/lib/files/types.ts (9) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/lib/sharedRead.ts (8) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/files.store.ts (8) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/panes/useShow.ts (9) · auto
├─ app/composables/session/useWorkingFolder.ts (2) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/environment.store.ts (9) · import
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/files/tree.ts (10) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
├─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
├─ ↪ modules/ui/types.ts (31) · type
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
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/files/preview.ts (5) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/lib/session/userTools.ts (6) · type
│  ├─ ↪ app/lib/visual.ts (5) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ modules/platform/identity.ts (5) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
└─ ↪ modules/ui/types.ts (31) · type
```

</details>

<details>
<summary>app/components/plugin/Pane.vue · 20 edges</summary>

```text
app/components/plugin/Pane.vue
├─ app/composables/extensions/usePluginFrame.ts (1) · import
│  ├─ ↪ app/composables/extensions/usePluginPane.ts (4) · auto
│  ├─ app/composables/extensions/usePluginPrompts.ts (1) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/files/useFileCommands.ts (3) · import
│  ├─ ↪ app/composables/settings/useAppearance.ts (8) · auto
│  ├─ ↪ app/lib/plugins/types.ts (16) · type
│  ├─ ↪ app/lib/plugins/ui.ts (2) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/lib/visual.ts (5) · import
│  ├─ ↪ app/stores/extensions.store.ts (18) · auto
│  ├─ ↪ modules/platform/identity.ts (5) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/plugins/types.ts (16) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
└─ ↪ modules/ui/types.ts (31) · type
```

</details>

<details>
<summary>app/components/sideChat/Pane.vue · 32 edges</summary>

```text
app/components/sideChat/Pane.vue
├─ ↪ app/components/composer/Models.vue (2) · view
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ ↪ app/composables/platform/useCopyText.ts (17) · import
├─ app/composables/sidechat/useSideChat.ts (1) · import
│  ├─ ↪ app/composables/composer/useQuoteRequests.ts (3) · import
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ app/lib/sidechat/controller.ts (2) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/lib/sidechat/types.ts (5) · type
│  │  └─ ↪ app/utils/composer.ts (29) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ app/stores/sideChat.store.ts (1) · import
│  │  ├─ ↪ app/lib/sidechat/controller.ts (2) · import
│  │  ├─ ↪ app/stores/session.store.ts (91) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/sidechat/types.ts (5) · type
├─ ↪ app/utils/composer.ts (29) · auto
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/level-slider/LevelSlider.vue (2) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
├─ ↪ modules/ui/components/overlay/picker/Picker.vue (2) · view
└─ ↪ modules/ui/types.ts (31) · type
```

</details>

<details>
<summary>app/components/simulator/Pane.vue · 25 edges</summary>

```text
app/components/simulator/Pane.vue
├─ ↪ app/composables/platform/useNow.ts (13) · import
├─ app/composables/simulator/useSessionSimulator.ts (1) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ app/lib/simulator/input.ts (1) · import
│  │  └─ ↪ modules/rpc/runtime/types.ts (35) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ app/stores/simulator.store.ts (1) · import
│  │  ├─ ↪ app/stores/session.store.ts (91) · import
│  │  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  │  ├─ ◆ pinia (48) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/rpc/runtime/types.ts (35) · type
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
└─ ↪ modules/ui/types.ts (31) · type
```

</details>

<details>
<summary>app/components/tasks/Pane.vue · 16 edges</summary>

```text
app/components/tasks/Pane.vue
├─ ↪ app/composables/panes/usePanes.ts (25) · import
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ app/lib/fixtures/tasks.ts (1) · import
├─ ↪ app/lib/panes/activity.ts (2) · import
├─ ↪ app/lib/session/activity.ts (4) · import
├─ ↪ app/lib/session/teamwork.ts (4) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/tasks.store.ts (6) · auto
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/data/activity-panel/ActivityPanel.vue (2) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/types.ts (31) · type
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/components/terminal/Pane.vue · 44 edges</summary>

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
│  │  │  ├─ ↪ app/composables/settings/useAppearance.ts (8) · auto
│  │  │  ├─ ↪ app/lib/terminal/screen.ts (4) · import
│  │  │  ├─ ↪ app/themes/index.ts (10) · type
│  │  │  ├─ ↪ modules/platform/desktop.ts (29) · import
│  │  │  └─ ◆ vue (211) · import
│  │  └─ ↪ app/lib/terminal/screen.ts (4) · type
│  ├─ ↪ app/lib/terminal/connection.ts (6) · type
│  ├─ ↪ app/lib/terminal/screen.ts (4) · type
│  ├─ ↪ app/lib/terminal/types.ts (6) · type
│  └─ app/stores/terminal.store.ts (2) · auto
│     ├─ ↪ app/lib/session/client.ts (29) · import
│     └─ ◆ pinia (48) · import
├─ ↪ app/composables/platform/useCopyText.ts (17) · import
├─ app/composables/terminal/useTerminalTabs.ts (1) · import
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · import
│  ├─ ↪ app/composables/panes/useShow.ts (9) · import
│  ├─ ↪ app/composables/terminal/useTerminalRequests.ts (3) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/lib/terminal/connection.ts (6) · type
│  ├─ ↪ app/lib/terminal/types.ts (6) · type
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/terminal.store.ts (2) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/terminal/screen.ts (4) · type
│  └─ ◆ @xterm/xterm (2) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ ↪ modules/ui/components/layout/panel/Panel.vue (12) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
└─ ↪ modules/ui/types.ts (31) · type
```

</details>

<details>
<summary>app/components/session/Create.vue · 45 edges</summary>

```text
app/components/session/Create.vue
├─ app/components/app/Mascot.vue (2) · view
│  └─ ◆ app/assets/mascot-cat-animated.svg (1) · import
├─ ↪ app/components/composer/Box.vue (2) · view
├─ app/components/composer/SessionControls.vue (2) · view ↓
├─ app/components/environment/DirectoryPicker.vue (5) · view
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
│  ├─ ↪ app/stores/environment.store.ts (9) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/navigation/keys/Keys.vue (8) · view
│  └─ ◆ vue (211) · import
├─ app/components/environment/FolderMenu.vue (2) · view
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
│  ├─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
│  └─ ◆ vue (211) · import
├─ ↪ app/components/page/Header.vue (4) · view
├─ app/components/session/create/EnvMenu.vue (1) · view ↓
├─ app/components/session/create/ProjectImport.vue (1) · view ↓
├─ app/components/session/create/RemoteStart.vue (1) · view ↓
├─ app/components/session/create/Worktree.vue (1) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ app/composables/composer/useSlashCommands.ts (4) · auto
├─ app/composables/session/useSessionDraft.ts (1) · import ↓
├─ ↪ app/lib/hosts/types.ts (21) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ modules/ui/components/form/field/Field.vue (17) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · import
│  └─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · import
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ modules/ui/components/form/option/Option.vue (4) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/utils/icons.ts (29) · type
│  └─ ↪ modules/ui/utils/navigation.ts (5) · import
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
```

</details>

<details>
<summary>app/components/composer/SessionControls.vue · 24 edges</summary>

```text
app/components/composer/SessionControls.vue
├─ app/components/composer/Models.vue (2) · view
│  ├─ ↪ app/composables/settings/usePinnedKeys.ts (2) · import
│  ├─ ↪ app/lib/acp/modelChoices.ts (4) · import
│  ├─ ↪ app/lib/providers/types.ts (31) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  └─ ↪ modules/ui/components/form/option/Option.vue (4) · view
├─ ↪ app/composables/composer/useSlashCommands.ts (4) · auto
├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · type
├─ ↪ app/lib/acp/modelChoices.ts (4) · type
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ app/utils/composer.ts (29) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ modules/ui/components/form/level-slider/LevelSlider.vue (2) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/types.ts (31) · type
│  ├─ ↪ modules/ui/utils/levels.ts (2) · import
│  └─ ◆ vue (211) · import
├─ ↪ modules/ui/components/form/option/Option.vue (4) · view
└─ modules/ui/components/overlay/picker/Picker.vue (2) · view
   └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/session/create/EnvMenu.vue · 14 edges</summary>

```text
app/components/session/create/EnvMenu.vue
├─ app/components/ssh/ConnectModal.vue (2) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/lib/ssh/index.ts (7) · type
│  ├─ ↪ app/stores/ssh.store.ts (5) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (7) · view
├─ ↪ app/lib/hosts/types.ts (21) · import
├─ ↪ app/lib/ssh/index.ts (7) · type
├─ ↪ app/stores/ssh.store.ts (5) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
└─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
```

</details>

<details>
<summary>app/components/session/create/ProjectImport.vue · 22 edges</summary>

```text
app/components/session/create/ProjectImport.vue
├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
├─ app/lib/import/project.ts (6) · import
│  ├─ ◆ @connectrpc/connect (31) · type
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/gen/harness/agent/v1/project_import_pb.ts (2) · type
│  ├─ app/lib/import/stream.ts (3) · import
│  │  ├─ ◆ @connectrpc/connect (31) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/import_pb.ts (5) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/import_sources_pb.ts (3) · type
│  │  ├─ ↪ app/lib/import/claudeCode.ts (6) · type
│  │  └─ ↪ app/lib/import/types.ts (11) · type
│  └─ ↪ modules/rpc/runtime/client.ts (29) · import
├─ app/stores/imports.store.ts (4) · auto
│  ├─ ↪ app/lib/import/claudeCode.ts (6) · type
│  ├─ ↪ app/lib/import/project.ts (6) · type
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  └─ ◆ pinia (48) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/components/session/create/RemoteStart.vue · 21 edges</summary>

```text
app/components/session/create/RemoteStart.vue
├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
├─ app/composables/hosts/useRemoteFolders.ts (2) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/remote/types.ts (12) · type
│  ├─ ↪ app/stores/remote.store.ts (5) · auto
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/error.ts (68) · import
├─ app/lib/remote/types.ts (12) · import
├─ ↪ app/stores/preferences.store.ts (8) · auto
├─ app/stores/remote.store.ts (5) · auto
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  └─ ◆ pinia (48) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
└─ ↪ modules/ui/types.ts (31) · type
```

</details>

<details>
<summary>app/composables/session/useSessionDraft.ts · 46 edges</summary>

```text
app/composables/session/useSessionDraft.ts
├─ app/composables/session/useSessionFolder.ts (1) · import
│  ├─ ◆ @bufbuild/protobuf (107) · import
│  ├─ ↪ app/composables/platform/useFolderPicker.ts (5) · import
│  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/environment.store.ts (9) · import
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  ├─ ↪ app/utils/composer.ts (29) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ app/composables/session/useSessionHost.ts (1) · import
│  ├─ ↪ app/lib/hosts/types.ts (21) · import
│  ├─ ↪ app/stores/hosts.store.ts (10) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ app/composables/session/useSessionLaunch.ts (1) · import
│  ├─ ↪ app/lib/hosts/types.ts (21) · import
│  ├─ ↪ app/lib/poll.ts (4) · import
│  ├─ ↪ app/lib/session/attachments.ts (13) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/hosts.store.ts (10) · import
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ app/composables/session/useSessionOptions.ts (1) · import
│  ├─ ↪ app/composables/session/useSessionDefaults.ts (4) · import
│  ├─ ↪ app/gen/harness/agent/v1/acp_pb.ts (10) · import
│  ├─ ↪ app/lib/acp/modelChoices.ts (4) · import
│  ├─ ↪ app/lib/session/catalog.ts (5) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · import
│  ├─ ↪ app/utils/composer.ts (29) · import
│  └─ ◆ vue (211) · import
├─ app/composables/session/useSessionPrompt.ts (1) · import
│  ├─ ↪ app/composables/composer/useComposerInput.ts (2) · import
│  ├─ ↪ app/composables/navigation/useDeepLinks.ts (2) · auto
│  ├─ ↪ app/lib/deeplink.ts (3) · type
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/issues.store.ts (11) · import
├─ ↪ app/stores/session.store.ts (91) · import
├─ ↪ app/utils/composer.ts (29) · import
├─ ↪ modules/locales/runtime.ts (315) · import
├─ ↪ modules/platform/ide.ts (5) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/components/session/Header.vue · 21 edges</summary>

```text
app/components/session/Header.vue
├─ app/components/composer/Tools.vue (1) · view
│  ├─ app/composables/composer/useComposerTools.ts (1) · import
│  │  ├─ ↪ app/composables/composer/useDemoRecordingPicker.ts (2) · auto
│  │  ├─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  │  ├─ ↪ app/lib/panes/registry.ts (11) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/stores/device.store.ts (13) · auto
│  │  ├─ ↪ app/stores/session.store.ts (91) · auto
│  │  ├─ app/utils/keepAwake.ts (1) · import
│  │  │  └─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ modules/platform/desktop.ts (29) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
├─ ↪ app/composables/panes/usePanes.ts (25) · auto
├─ ↪ app/lib/panes/registry.ts (11) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
```

</details>

<details>
<summary>app/components/transcript/Frame.vue · 132 edges</summary>

```text
app/components/transcript/Frame.vue
├─ app/components/image/Viewer.vue (1) · view ↓
├─ app/components/markdown/Block.vue (11) · view
│  ├─ ↪ app/composables/settings/useAppearance.ts (8) · auto
│  └─ app/utils/markdown.ts (1) · auto
│     ├─ ↪ app/themes/index.ts (10) · import
│     ├─ ◆ hast-util-from-html (1) · import
│     ├─ ◆ katex (1) · import
│     └─ ◆ temml (1) · import
├─ app/components/transcript/message/Actions.vue (1) · view
│  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  ├─ ↪ app/lib/session/delivery.ts (5) · import
│  ├─ ↪ app/utils/format.ts (22) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/transcript/message/Selection.vue (1) · view
│  ├─ ↪ app/composables/composer/useQuoteRequests.ts (3) · auto
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  └─ ↪ modules/locales/runtime.ts (315) · auto
├─ app/components/transcript/message/Thinking.vue (1) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/transcript/message/User.vue (1) · view ↓
├─ app/components/transcript/output/Files.vue (1) · view ↓
├─ app/components/transcript/output/Findings.vue (1) · view
│  ├─ ↪ app/composables/panes/useShow.ts (9) · auto
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/lib/session/userTools.ts (6) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
├─ app/components/transcript/output/Visual.vue (1) · view ↓
├─ app/components/transcript/request/Computer.vue (1) · view ↓
├─ app/components/transcript/request/Permission.vue (1) · view
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
├─ app/components/transcript/request/Plan.vue (1) · view
│  ├─ ↪ app/components/markdown/Block.vue (11) · view
│  ├─ app/composables/session/useCardDraft.ts (2) · auto
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/utils/composer.ts (29) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
├─ app/components/transcript/request/Question.vue (1) · view ↓
├─ app/components/transcript/request/Site.vue (1) · view ↓
├─ app/components/transcript/request/Skill.vue (1) · view
│  ├─ ↪ app/components/transcript/request/Device.vue (2) · view
│  ├─ ↪ app/composables/transcript/useDeviceRequest.ts (3) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  └─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
├─ app/components/transcript/session/Card.vue (1) · view ↓
├─ app/components/transcript/session/Chapters.vue (1) · view
│  ├─ ↪ app/lib/session/links.ts (6) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ app/components/transcript/session/Event.vue (1) · view
│  ├─ ↪ app/components/markdown/Block.vue (11) · view
│  ├─ ↪ app/components/transcript/session/Row.vue (2) · view
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/utils/format.ts (22) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/transcript/session/Next.vue (1) · view
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ app/components/transcript/tool/Call.vue (3) · view ↓
├─ app/components/transcript/tool/Cluster.vue (1) · view ↓
├─ app/components/transcript/tool/Group.vue (1) · view
│  ├─ ↪ app/components/transcript/tool/Call.vue (3) · view
│  ├─ ↪ app/components/transcript/tool/Row.vue (2) · view
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ app/components/transcript/tool/Shell.vue (1) · view ↓
├─ app/components/transcript/tool/Task.vue (1) · view
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ app/stores/tasks.store.ts (6) · auto
│  │  ├─ ↪ app/lib/session/client.ts (29) · import
│  │  └─ ◆ pinia (48) · import
│  ├─ ↪ app/utils/format.ts (22) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/transcript/tool/Todo.vue (1) · view
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · import
│  ├─ app/lib/session/todoWork.ts (1) · import
│  │  ├─ ↪ app/lib/session/activity.ts (4) · import
│  │  └─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/transcript/tool/Worktree.vue (1) · view
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/utils/format.ts (22) · auto
│  ├─ ↪ app/utils/highlight.ts (8) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ app/composables/panes/usePanes.ts (25) · auto
├─ app/composables/platform/useNow.ts (13) · auto
│  └─ ◆ vue (211) · import
├─ app/composables/transcript/useTranscriptActions.ts (1) · import ↓
├─ app/composables/transcript/useTranscriptViewport.ts (1) · import
│  ├─ ↪ app/lib/session/links.ts (6) · import
│  ├─ ↪ app/lib/session/transcript.ts (2) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ◆ vue (211) · import
├─ app/lib/session/delivery.ts (5) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/session/links.ts (6) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/turnState.ts (8) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/brand/mark/Mark.vue (3) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/image/Viewer.vue · 13 edges</summary>

```text
app/components/image/Viewer.vue
├─ app/composables/navigation/useImageViewer.ts (4) · auto
├─ ↪ app/lib/session/objects.ts (10) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ app/utils/tools.ts (17) · auto
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/utils/composer.ts (29) · import
│  ├─ ↪ app/utils/format.ts (22) · import
│  ├─ ↪ app/utils/show.ts (3) · import
│  ├─ ◆ diff (2) · import
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
└─ ↪ modules/ui/components/overlay/modal/Modal.vue (7) · view
```

</details>

<details>
<summary>app/components/transcript/message/User.vue · 19 edges</summary>

```text
app/components/transcript/message/User.vue
├─ app/components/transcript/message/Media.vue (1) · view
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ app/components/transcript/message/Review.vue (1) · view
│  ├─ ↪ app/utils/review.ts (3) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ app/composables/navigation/useImageViewer.ts (4) · auto
├─ app/lib/plugins/ui.ts (2) · import
│  └─ ↪ app/lib/visual.ts (5) · import
├─ ↪ app/lib/session/delivery.ts (5) · import
├─ ↪ app/lib/session/objects.ts (10) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ app/lib/visual.ts (5) · import
├─ app/utils/review.ts (3) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/transcript/output/Files.vue · 15 edges</summary>

```text
app/components/transcript/output/Files.vue
├─ app/composables/files/useSentFiles.ts (2) · auto
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · auto
│  ├─ ↪ app/lib/download.ts (4) · import
│  ├─ ↪ app/lib/session/objects.ts (10) · import
│  ├─ ↪ app/lib/session/userTools.ts (6) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ↪ app/stores/files.store.ts (8) · import
│  └─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/userTools.ts (6) · import
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
└─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
```

</details>

<details>
<summary>app/components/transcript/output/Visual.vue · 20 edges</summary>

```text
app/components/transcript/output/Visual.vue
├─ app/composables/panes/useVisualFrame.ts (2) · import
│  ├─ ↪ app/composables/panes/useVisualPane.ts (3) · type
│  ├─ ↪ app/composables/settings/useAppearance.ts (8) · auto
│  ├─ ↪ app/lib/visual.ts (5) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/platform/identity.ts (5) · import
│  └─ ◆ vue (211) · import
├─ app/composables/panes/useVisualPane.ts (3) · auto
│  └─ ↪ app/composables/panes/usePanes.ts (25) · auto
├─ ↪ app/composables/platform/useCopyText.ts (17) · import
├─ app/lib/download.ts (4) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ modules/platform/download.ts (5) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/overlay/menu-item/MenuItem.vue (19) · view
└─ ↪ modules/ui/components/overlay/menu/Menu.vue (16) · view
```

</details>

<details>
<summary>app/components/transcript/request/Computer.vue · 20 edges</summary>

```text
app/components/transcript/request/Computer.vue
├─ app/components/transcript/request/Device.vue (2) · view
│  ├─ ↪ app/composables/transcript/useDeviceRequest.ts (3) · type
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
│  └─ ↪ modules/ui/utils/icons.ts (29) · type
├─ app/composables/transcript/useDeviceRequest.ts (3) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/device.store.ts (13) · auto
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  ├─ ↪ modules/platform/desktop.ts (29) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/computer.ts (6) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
```

</details>

<details>
<summary>app/components/transcript/request/Question.vue · 10 edges</summary>

```text
app/components/transcript/request/Question.vue
├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
├─ ↪ app/composables/session/useCardDraft.ts (2) · auto
├─ ↪ app/lib/session/question.ts (2) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
```

</details>

<details>
<summary>app/components/transcript/request/Site.vue · 18 edges</summary>

```text
app/components/transcript/request/Site.vue
├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
├─ app/lib/browser/types.ts (10) · type
│  ├─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · import+type
│  ├─ ↪ app/gen/harness/agent/v1/preview_pb.ts (2) · import+type
│  ├─ app/lib/browser/connection.ts (8) · type
│  │  ├─ ◆ @bufbuild/protobuf (107) · import
│  │  ├─ ↪ app/gen/harness/agent/v1/browser_pb.ts (6) · import
│  │  ├─ ↪ app/lib/browser/state.ts (8) · import
│  │  ├─ modules/rpc/runtime/socket.retry.ts (2) · import
│  │  └─ modules/rpc/runtime/socket.ts (2) · import
│  └─ ↪ app/lib/browser/state.ts (8) · import+type
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/browser.store.ts (6) · import
├─ ↪ app/stores/connection.store.ts (71) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
└─ ↪ modules/ui/components/layout/card/Card.vue (9) · view
```

</details>

<details>
<summary>app/components/transcript/session/Card.vue · 10 edges</summary>

```text
app/components/transcript/session/Card.vue
├─ app/components/transcript/session/Row.vue (2) · view
│  ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ app/lib/session/links.ts (6) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/transcript/tool/Call.vue · 50 edges</summary>

```text
app/components/transcript/tool/Call.vue
├─ ↪ app/components/diff/View.vue (2) · view
├─ app/components/transcript/tool/Agent.vue (1) · view
│  ├─ ↪ app/components/markdown/Block.vue (11) · view
│  ├─ ↪ app/composables/panes/usePanes.ts (25) · import
│  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/stores/tasks.store.ts (6) · auto
│  ├─ ↪ app/utils/format.ts (22) · auto
│  ├─ ↪ app/utils/tools.ts (17) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ app/components/transcript/tool/Output.vue (2) · view
│  └─ ↪ app/utils/highlight.ts (8) · type
├─ app/components/transcript/tool/OutputToggle.vue (2) · view
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  └─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
├─ ↪ app/composables/navigation/useImageViewer.ts (4) · auto
├─ ↪ app/composables/session/useSessionLinks.ts (3) · auto
├─ app/composables/transcript/useToolCall.ts (1) · import
│  ├─ ↪ app/composables/panes/useShow.ts (9) · auto
│  ├─ app/composables/transcript/useToolHeader.ts (2) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/composables/platform/useNow.ts (13) · auto
│  │  ├─ ↪ app/lib/error.ts (68) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/stores/session.store.ts (91) · auto
│  │  ├─ ↪ app/stores/tasks.store.ts (6) · auto
│  │  ├─ ↪ app/utils/tools.ts (17) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ↪ app/utils/highlight.ts (8) · import
│  ├─ ↪ app/utils/show.ts (3) · import
│  ├─ app/utils/toolOutput.ts (1) · import
│  │  ├─ ↪ app/lib/session/types.ts (159) · type
│  │  ├─ ↪ app/utils/highlight.ts (8) · import
│  │  └─ ↪ app/utils/tools.ts (17) · import
│  ├─ ↪ app/utils/tools.ts (17) · import
│  ├─ ↪ modules/platform/ide.ts (5) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/session/objects.ts (10) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/utils/highlight.ts (8) · auto
├─ ↪ app/utils/tools.ts (17) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/transcript/tool/Cluster.vue · 21 edges</summary>

```text
app/components/transcript/tool/Cluster.vue
├─ ↪ app/components/markdown/Block.vue (11) · view
├─ app/components/transcript/tool/Row.vue (2) · view
│  ├─ ↪ app/components/transcript/tool/Call.vue (3) · view
│  ├─ ↪ app/composables/transcript/useToolHeader.ts (2) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  ├─ ↪ app/utils/tools.ts (17) · auto
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
├─ ↪ app/composables/navigation/useImageViewer.ts (4) · auto
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ ↪ app/lib/session/objects.ts (10) · import
├─ app/lib/session/transcript.ts (2) · type
│  ├─ ↪ app/lib/session/links.ts (6) · import
│  ├─ ↪ app/lib/session/types.ts (159) · type
│  └─ ↪ app/lib/session/userTools.ts (6) · import
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ app/utils/tools.ts (17) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/transcript/tool/Shell.vue · 10 edges</summary>

```text
app/components/transcript/tool/Shell.vue
├─ ↪ app/components/transcript/tool/Output.vue (2) · view
├─ ↪ app/components/transcript/tool/OutputToggle.vue (2) · view
├─ ↪ app/composables/platform/useNow.ts (13) · auto
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ app/utils/format.ts (22) · auto
├─ ↪ app/utils/highlight.ts (8) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/composables/transcript/useTranscriptActions.ts · 15 edges</summary>

```text
app/composables/transcript/useTranscriptActions.ts
├─ ↪ app/composables/platform/useCopyText.ts (17) · import
├─ app/composables/speech/useReadAloud.ts (3) · auto
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ app/lib/speech/player.ts (2) · import
│  │  └─ ↪ app/lib/speech/types.ts (10) · type
│  ├─ app/lib/speech/speakable.ts (1) · import
│  ├─ ↪ app/lib/speech/types.ts (10) · import
│  └─ ↪ app/stores/speech.store.ts (5) · import
├─ ↪ app/lib/error.ts (68) · import
├─ app/lib/session/turn.ts (1) · import
│  └─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/lib/session/types.ts (159) · type
├─ ↪ app/stores/session.store.ts (91) · auto
├─ ↪ modules/locales/runtime.ts (315) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/composables/panes/usePaneLayout.ts · 12 edges</summary>

```text
app/composables/panes/usePaneLayout.ts
├─ app/composables/panes/usePaneDrag.ts (1) · import
│  ├─ ↪ app/lib/panes/layout.ts (5) · import
│  ├─ ↪ app/lib/panes/registry.ts (11) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/composables/panes/usePanes.ts (25) · import
├─ ↪ app/lib/panes/layout.ts (5) · import+type
├─ ↪ app/lib/panes/registry.ts (11) · type
├─ app/lib/panes/storage.ts (2) · import
│  ├─ ↪ app/lib/panes/layout.ts (5) · type
│  └─ ↪ app/lib/panes/registry.ts (11) · import
├─ ↪ app/stores/session.store.ts (91) · auto
└─ ◆ vue (211) · import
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
├─ app/components/issues/ProjectForm.vue (1) · view ↓
├─ ↪ app/components/page/Shell.vue (6) · view
├─ app/composables/issues/useIssueWorkspace.ts (1) · import ↓
├─ app/lib/issues/types.ts (27) · import ↓
├─ app/stores/issues.store.ts (11) · import ↓
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
├─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
└─ ◆ pinia (48) · import
```

</details>

<details>
<summary>app/components/issues/BoardForm.vue · 29 edges</summary>

```text
app/components/issues/BoardForm.vue
├─ app/components/issues/Editor.vue (2) · view
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  └─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ app/components/issues/TrackerBinding.vue (1) · view
│  ├─ ↪ app/composables/issues/useTrackerChoices.ts (3) · type
│  ├─ ↪ app/lib/issues/types.ts (27) · type
│  ├─ ↪ app/lib/library/types.ts (21) · import
│  ├─ ↪ app/stores/issues.store.ts (11) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  └─ ◆ vue (211) · import
├─ app/composables/issues/useTrackerChoices.ts (3) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ app/stores/trackers.store.ts (5) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/issues/types.ts (27) · import
├─ ↪ app/lib/library/types.ts (21) · import
├─ ↪ app/stores/issues.store.ts (11) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
└─ ↪ modules/ui/components/form/input/Input.vue (57) · view
```

</details>

<details>
<summary>app/components/issues/Detail.vue · 22 edges</summary>

```text
app/components/issues/Detail.vue
├─ app/composables/issues/useIssueDetail.ts (1) · import
│  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  ├─ app/composables/issues/useIssueDrafts.ts (2) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/stores/issues.store.ts (11) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ app/stores/issues.store.ts (11) · import
│  ├─ ↪ app/stores/session.store.ts (91) · auto
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/issues/types.ts (27) · import
├─ ↪ app/lib/library/types.ts (21) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
└─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
```

</details>

<details>
<summary>app/components/issues/ProjectForm.vue · 11 edges</summary>

```text
app/components/issues/ProjectForm.vue
├─ ↪ app/components/issues/Editor.vue (2) · view
├─ ↪ app/composables/issues/useTrackerChoices.ts (3) · import
├─ ↪ app/lib/issues/types.ts (27) · import
├─ ↪ app/lib/library/types.ts (21) · import
├─ ↪ app/stores/issues.store.ts (11) · import
├─ ↪ modules/locales/runtime.ts (315) · auto
├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
└─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · view
```

</details>

<details>
<summary>app/composables/issues/useIssueWorkspace.ts · 13 edges</summary>

```text
app/composables/issues/useIssueWorkspace.ts
├─ app/composables/issues/useIssueCreation.ts (1) · import
│  ├─ ↪ app/composables/issues/useIssueDrafts.ts (2) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  ├─ ↪ app/stores/issues.store.ts (11) · import
│  └─ ◆ vue (211) · import
├─ app/composables/issues/useIssueList.ts (1) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · type
│  ├─ ↪ app/stores/issues.store.ts (11) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/error.ts (68) · import
├─ ↪ app/lib/issues/types.ts (27) · type
├─ ↪ app/stores/issues.store.ts (11) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/lib/issues/types.ts · 23 edges</summary>

```text
app/lib/issues/types.ts
├─ app/gen/harness/agent/v1/trackers_pb.ts (4) · type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  ├─ ↪ app/gen/harness/library/v1/knowledge_connections_pb.ts (4) · import+type
│  ├─ ↪ app/gen/harness/library/v1/knowledge_pb.ts (4) · import+type
│  ├─ ↪ app/gen/harness/library/v1/projects_pb.ts (4) · import+type
│  └─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (7) · import+type
├─ app/gen/harness/library/v1/boards_pb.ts (3) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (7) · import+type
├─ app/gen/harness/library/v1/knowledge_connections_pb.ts (4) · type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (7) · import+type
├─ app/gen/harness/library/v1/projects_pb.ts (4) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  ├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
│  └─ ↪ app/gen/harness/library/v1/tracker_connections_pb.ts (7) · import+type
├─ app/gen/harness/library/v1/tracker_connections_pb.ts (7) · import+type
│  ├─ ◆ @bufbuild/protobuf (107) · type
│  └─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
└─ ↪ modules/locales/runtime.ts (315) · import
```

</details>

<details>
<summary>app/stores/issues.store.ts · 16 edges</summary>

```text
app/stores/issues.store.ts
├─ app/lib/issues/selection.ts (1) · import
│  ├─ ↪ app/lib/error.ts (68) · import
│  ├─ ↪ app/lib/issues/types.ts (27) · import
│  └─ ◆ vue (211) · import
├─ ↪ app/lib/issues/types.ts (27) · type
├─ ↪ app/lib/operations.ts (22) · import
├─ ↪ app/lib/session/client.ts (29) · import
├─ ↪ app/stores/connection.store.ts (71) · import
├─ app/stores/trackers.store.ts (5) · import
│  ├─ ↪ app/lib/operations.ts (22) · import
│  ├─ ↪ app/lib/session/client.ts (29) · import
│  ├─ ↪ app/stores/connection.store.ts (71) · import
│  ├─ ◆ pinia (48) · import
│  └─ ◆ vue (211) · import
├─ ◆ pinia (48) · import
└─ ◆ vue (211) · import
```

</details>

<details>
<summary>app/pages/knowledge.vue · 25 edges</summary>

```text
app/pages/knowledge.vue
├─ app/components/knowledge/Page.vue (1) · view
│  ├─ ↪ app/components/page/Shell.vue (6) · view
│  ├─ app/composables/knowledge/useKnowledgeBrowser.ts (1) · import
│  │  ├─ ↪ app/lib/library/types.ts (21) · import
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/library.store.ts (8) · import
│  │  └─ ◆ vue (211) · import
│  ├─ app/composables/knowledge/useKnowledgeEditor.ts (1) · import
│  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
│  │  ├─ ↪ app/lib/library/types.ts (21) · import
│  │  ├─ ↪ app/stores/connection.store.ts (71) · import
│  │  ├─ ↪ app/stores/library.store.ts (8) · import
│  │  ├─ ↪ modules/locales/runtime.ts (315) · import
│  │  └─ ◆ vue (211) · import
│  ├─ ↪ app/lib/library/types.ts (21) · import
│  ├─ ↪ modules/locales/runtime.ts (315) · auto
│  ├─ ↪ modules/platform/components/AppExternalLink.vue (13) · view
│  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
│  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
│  ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
│  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
│  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
│  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
│  └─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
└─ ↪ app/components/page/Frame.vue (6) · view
```

</details>

<details>
<summary>app/pages/scheduled.vue · 75 edges</summary>

```text
app/pages/scheduled.vue
├─ ↪ app/components/page/Frame.vue (6) · view
└─ app/components/scheduled/Page.vue (1) · view
   ├─ ↪ app/components/page/Shell.vue (6) · view
   ├─ app/components/scheduled/Modal.vue (1) · view
   │  ├─ app/composables/schedule/useScheduleForm.ts (1) · import
   │  │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
   │  │  ├─ ↪ app/lib/schedule/types.ts (9) · import
   │  │  ├─ ↪ app/stores/schedule.store.ts (2) · import
   │  │  ├─ ↪ modules/locales/runtime.ts (315) · import
   │  │  ├─ ↪ modules/ui/types.ts (31) · type
   │  │  └─ ◆ vue (211) · import
   │  ├─ ↪ app/lib/schedule/types.ts (9) · import
   │  ├─ ↪ modules/locales/runtime.ts (315) · auto
   │  ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
   │  ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
   │  ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
   │  ├─ ↪ modules/ui/components/form/field/Field.vue (17) · view
   │  ├─ ↪ modules/ui/components/form/input/Input.vue (57) · view
   │  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · view
   │  ├─ ↪ modules/ui/components/form/textarea/Textarea.vue (15) · view
   │  ├─ modules/ui/components/layout/disclosure-row/DisclosureRow.vue (5) · view
   │  │  └─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
   │  ├─ modules/ui/components/layout/settings-select/SettingsSelect.vue (8) · view
   │  │  ├─ ↪ modules/ui/components/form/select/Select.vue (39) · import
   │  │  ├─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · import
   │  │  └─ ↪ modules/ui/types.ts (31) · type
   │  ├─ modules/ui/components/layout/settings-toggle/SettingsToggle.vue (19) · view
   │  │  ├─ ↪ modules/ui/components/form/toggle/Toggle.vue (25) · import
   │  │  └─ ↪ modules/ui/components/layout/settings-row/SettingsRow.vue (17) · import
   │  └─ ↪ modules/ui/components/overlay/modal/Modal.vue (7) · view
   ├─ app/composables/schedule/useScheduleList.ts (1) · import
   │  ├─ ↪ app/composables/forms/useFormSubmission.ts (36) · import
   │  ├─ app/composables/settings/useSettingsAction.ts (17) · import
   │  │  ├─ ↪ app/lib/error.ts (68) · import
   │  │  └─ ◆ vue (211) · import
   │  ├─ ↪ app/lib/schedule/types.ts (9) · import
   │  ├─ app/stores/schedule.store.ts (2) · import
   │  │  ├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · type
   │  │  ├─ ↪ app/lib/hosts/types.ts (21) · type
   │  │  ├─ ↪ app/lib/operations.ts (22) · import
   │  │  ├─ ↪ app/lib/schedule/types.ts (9) · import
   │  │  ├─ ↪ app/lib/session/client.ts (29) · import
   │  │  ├─ ↪ app/lib/sharedRead.ts (8) · import
   │  │  ├─ ↪ app/stores/connection.store.ts (71) · import
   │  │  ├─ ↪ app/stores/environment.store.ts (9) · import
   │  │  ├─ ↪ app/stores/hosts.store.ts (10) · import
   │  │  ├─ ↪ app/stores/preferences.store.ts (8) · import
   │  │  ├─ ◆ pinia (48) · import
   │  │  └─ ◆ vue (211) · import
   │  ├─ ↪ modules/locales/runtime.ts (315) · import
   │  ├─ ◆ pinia (48) · import
   │  └─ ◆ vue (211) · import
   ├─ ↪ app/composables/session/useSessionNavigation.ts (7) · import
   ├─ app/lib/schedule/templates.ts (1) · import
   │  ├─ ↪ app/lib/schedule/types.ts (9) · import
   │  ├─ ↪ modules/locales/runtime.ts (315) · import
   │  └─ ↪ modules/ui/utils/icons.ts (29) · type
   ├─ app/lib/schedule/types.ts (9) · import
   │  ├─ ◆ @bufbuild/protobuf (107) · import
   │  ├─ ↪ app/gen/harness/agent/v1/schedules_pb.ts (3) · import
   │  └─ ↪ modules/locales/runtime.ts (315) · import
   ├─ ↪ app/stores/session.store.ts (91) · auto
   ├─ ↪ modules/locales/runtime.ts (315) · auto
   ├─ modules/ui/components/brand/monogram/Monogram.vue (15) · view
   │  ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
   │  ├─ ↪ modules/ui/utils/icons.ts (29) · type
   │  ├─ modules/ui/utils/providerLogos.ts (2) · import
   │  └─ ◆ vue (211) · import
   ├─ ↪ modules/ui/components/element/button/Button.vue (128) · view
   ├─ ↪ modules/ui/components/element/icon-button/IconButton.vue (41) · view
   ├─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
   ├─ ↪ modules/ui/components/feedback/empty/Empty.vue (19) · view
   ├─ ↪ modules/ui/components/feedback/loader/Loader.vue (11) · view
   ├─ ↪ modules/ui/components/feedback/notice/Notice.vue (65) · view
   └─ ↪ modules/ui/components/navigation/tabs/Tabs.vue (12) · view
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
<summary>app/components/transcript/message/Link.vue · 3 edges</summary>

```text
app/components/transcript/message/Link.vue
├─ ↪ app/composables/session/useSessionLinks.ts (3) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/components/transcript/message/Reference.vue · 3 edges</summary>

```text
app/components/transcript/message/Reference.vue
├─ ↪ app/composables/panes/usePanes.ts (25) · auto
├─ ↪ modules/locales/runtime.ts (315) · auto
└─ ↪ modules/ui/components/element/icon/Icon.vue (112) · view
```

</details>

<details>
<summary>app/gen/harness/decision/v1/decision_pb.ts · 2 edges</summary>

```text
app/gen/harness/decision/v1/decision_pb.ts
├─ ◆ @bufbuild/protobuf (107) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/ide/v1/bridge_pb.ts · 2 edges</summary>

```text
app/gen/harness/ide/v1/bridge_pb.ts
├─ ◆ @bufbuild/protobuf (107) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/library/v1/transcripts_pb.ts · 2 edges</summary>

```text
app/gen/harness/library/v1/transcripts_pb.ts
├─ ◆ @bufbuild/protobuf (107) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/objects/v1/objects_pb.ts · 3 edges</summary>

```text
app/gen/harness/objects/v1/objects_pb.ts
├─ ◆ @bufbuild/protobuf (107) · type
├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
└─ ↪ app/gen/harness/common/v1/object_pb.ts (6) · import+type
```

</details>

<details>
<summary>app/gen/harness/prompts/v1/prompts_pb.ts · 2 edges</summary>

```text
app/gen/harness/prompts/v1/prompts_pb.ts
├─ ◆ @bufbuild/protobuf (107) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/search/v1/search_pb.ts · 2 edges</summary>

```text
app/gen/harness/search/v1/search_pb.ts
├─ ◆ @bufbuild/protobuf (107) · type
└─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
```

</details>

<details>
<summary>app/gen/harness/sync/v1/sync_pb.ts · 4 edges</summary>

```text
app/gen/harness/sync/v1/sync_pb.ts
├─ ◆ @bufbuild/protobuf (107) · type
├─ ◆ @bufbuild/protobuf/codegenv2 (87) · import+type
├─ ↪ app/gen/harness/agent/v1/agent_pb.ts (51) · import+type
└─ ↪ app/gen/harness/common/v1/scope_pb.ts (4) · import+type
```

</details>

<details>
<summary>app/lib/browser/index.ts · 4 edges</summary>

```text
app/lib/browser/index.ts
├─ ↪ app/lib/browser/connect.ts (2) · import
├─ ↪ app/lib/browser/connection.ts (8) · import+type
├─ ↪ app/lib/browser/mock.ts (2) · import
└─ ↪ app/lib/browser/types.ts (10) · import+type
```

</details>

<details>
<summary>app/lib/files/index.ts · 3 edges</summary>

```text
app/lib/files/index.ts
├─ ↪ app/lib/files/connect.ts (2) · import
├─ ↪ app/lib/files/mock.ts (2) · import
└─ ↪ app/lib/files/types.ts (9) · import+type
```

</details>

<details>
<summary>app/lib/terminal/index.ts · 4 edges</summary>

```text
app/lib/terminal/index.ts
├─ ↪ app/lib/terminal/connect.ts (2) · import
├─ ↪ app/lib/terminal/connection.ts (6) · import+type
├─ ↪ app/lib/terminal/mock.ts (2) · import
└─ ↪ app/lib/terminal/types.ts (6) · type
```

</details>
