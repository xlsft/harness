# harness ui

The desktop and mobile frontend for harness, built with [Nuxt 4](https://nuxt.com) and [Nuxt UI v4](https://ui.nuxt.com). It implements the "harness desktop" design in [`docs/design/ui`](../../docs/design/ui).

> **Status:** first iteration. Every desktop screen of the design renders on scripted data (the mock transport); the Connect transport talks to a real `harness-client serve --listen` (see [Running against a real client](#running-against-a-real-client)).

## Development

```bash
pnpm install
pnpm dev --port 3210   # http://localhost:3210 (pick a free port)
pnpm lint
pnpm typecheck
pnpm test              # Vitest covers domain logic and component interactions
pnpm build
```

Transport, from runtime config:

| Variable | Default | |
|---|---|---|
| `NUXT_PUBLIC_TRANSPORT` | `mock` | `mock` replays scripted `harness.agent.v1` events; `connect` talks to a client; `web` is the build the server image serves: the user connects a client from the page, and what needs none talks to the server with the session cookie (`app/components/web/Console.vue`, [deploy/README.md](../../deploy/README.md#web-ui)) |
| `NUXT_PUBLIC_AGENT_URL` | — | AgentService base URL for `connect` |
| `NUXT_PUBLIC_AGENT_TOKEN` | — | Bearer token of the client; an `?agentToken=` query parameter overrides it for the tab |

In an editor extension (`packages/vscode`), the page gets its endpoint from `window.__HARNESS_IDE__` instead (`modules/platform/ide.ts`), and a build with `HARNESS_UI_TARGET=ide` routes by hash and asks nothing of a server.

Generated code (`app/gen`) comes from the root `buf.gen.yaml` (`buf generate` at the repository root, after `pnpm install` here for `protoc-gen-es`).

## Running against a real client

`harness-client serve --listen` serves AgentService to browsers: the Connect protocol over HTTP/1.1 and h2c, with server streaming for `Subscribe`.

```bash
# 1. Start the client (signed in with `harness-client login`, or HARNESS_SERVER_URL + HARNESS_ACCESS_TOKEN).
#    Pick any free port; the listener binds loopback only.
harness-client serve --listen 127.0.0.1:7801
#   harness-client: serving AgentService on http://127.0.0.1:7801 (Connect over HTTP/1.1 and h2c)
#   harness-client: bearer token (also in ~/.harness/agent-token, mode 0600): 3f9c…

# 2. Start the UI with the connect transport and the token.
NUXT_PUBLIC_TRANSPORT=connect \
NUXT_PUBLIC_AGENT_URL=http://127.0.0.1:7801 \
NUXT_PUBLIC_AGENT_TOKEN="$(cat "${HARNESS_HOME:-$HOME/.harness}/agent-token")" \
pnpm dev --port 3210
```

Instead of `NUXT_PUBLIC_AGENT_TOKEN` you can open `http://localhost:3210/?agentToken=<token>` once: the UI keeps the token in `sessionStorage` for that tab and removes it from the address bar.

The listener is not an open door. Every request needs `Authorization: Bearer <token>` (compared in constant time; 401 otherwise). Requests with an `Origin` outside the allowlist get 403, as do requests whose `Host` is not loopback or the bind address (DNS rebinding). The generated token is random per start and its file is removed on exit, so after restarting the client pass the new token. Client flags:

| Flag | Env | Default | |
|---|---|---|---|
| `--listen host:port` | `HARNESS_AGENT_LISTEN` | — | TCP address; combinable with `--socket` |
| `--token` | `HARNESS_AGENT_TOKEN` | random per start | At least 16 characters; prefer the env var (flags show up in `ps`) |
| `--cors-origin` (repeatable) | `HARNESS_AGENT_CORS_ORIGINS` (comma-separated) | `http://localhost:3210`, `http://127.0.0.1:3210` | Exact browser origins allowed to call the client; add yours when the UI runs on another port |
| `--allow-non-loopback` | — | off | Allows a non-loopback `--listen` address, with a loud warning: plain HTTP, the token is the only protection |

`scripts/e2e/ui-connect.sh` checks all of this end to end with the fake gateway: it starts a client, probes the access rules with curl, then runs `test/connect.live.test.ts` (this package's `ConnectTransport` streaming a turn).

## Screens

The URL holds the layout, so every screen of the design is linkable:

| Design artboard | URL |
|---|---|
| Main | `/` |
| MainTerminal | `/?pane=terminal&menu=settings` |
| MainBrowser | `/?pane=browser&menu=settings` |
| MainFiles | `/?pane=files` |
| MainArtifact | `/?pane=artifact` |
| MainSideChat | `/?pane=sidechat` |
| MainTasks | `/?pane=tasks&menu=tools` |
| MainAgents | `/?pane=agents` |
| MainArtifactsGrid / List | `/artifacts`, `/artifacts?view=list` |

Open a specific session with `?session=<id>`. Use `?pane=none` to close all right panels or `?panes=terminal,files,browser` to inspect narrow splits. The page consumes the query once and remembers each session's open panels and layout separately.

With the mock, a message sent to an idle session starts a live turn: text containing "plan" proposes a plan, "ask" or "question" asks a question, anything else runs a Bash command that asks for permission. Messages typed during a turn queue up. Reference screenshots (1440×900, plus a few at phone width) are in `testdata/screens`.

## Where to change the UI

Follow the [architecture map](../../docs/ui/ARCHITECTURE.md) for module boundaries, state lifetimes and focused tests.

| Change | Owner | Example |
|---|---|---|
| Shared appearance or keyboard behavior | [UI kit](modules/ui/components) | [Tabs](modules/ui/components/navigation/tabs/Tabs.vue) owns selection, overflow and keyboard focus. |
| Workspace tools, shortcuts and starting widths | [Panel registry](app/lib/panes/registry.ts) | A panel can appear in the session header, the tools menu or both. |
| Split geometry, saved layouts and drag gestures | [Layout](app/lib/panes/layout.ts), [storage](app/lib/panes/storage.ts) and [drag](app/composables/panes/usePaneDrag.ts) | [PaneHost](app/components/pane/Host.vue) connects panel controls to the active session. |
| Session-specific workflows | Feature composables and [stores](app/stores) | [File navigation](app/composables/files/useFileNavigation.ts) resolves links. [File actions](app/composables/files/useFileActions.ts) supplies commands to the tree and viewer. |
| Protocol and platform integration | [RPC adapters](modules/rpc/runtime) and [platform bridges](modules/platform) | The [scenario](modules/rpc/runtime/scenario.ts) supplies scripted events to the mock client. |
| Colors, typography and icons | [Theme](app/assets/css/main.css), [Nuxt UI defaults](app/app.config.ts) and [icons](modules/ui/utils/icons.ts) | Regenerate icon paths with `scripts/design-icons.py`. |

### Add a workspace panel

1. Start with a feature view under `app/components/<entity>/Pane.vue`. Register its lazy import, translated title, dimensions and available actions in the [registry](app/lib/panes/registry.ts). The registry key is persisted in links and saved layouts.
2. Use `UiPanel` with the host's `controls`. Put workspace `UiTabs` in the `tabs` slot and menus in `actions`. Use the optional `toolbar` slot for a second row of controls outside the drag handle. The header handles narrow splits. [Terminal](app/components/terminal/Pane.vue) and [Browser](app/components/browser/Pane.vue) use the same shell.
3. Keep loading, cancellation and cleanup with the feature that starts the work. [Browser session](app/composables/browser/useSessionBrowser.ts) owns its connection. [Browser surface](app/composables/browser/useBrowserSurface.ts) owns rendering and input. Test a session switch while a request is pending.
4. Check the panel at full width and beside two other panels. Open a menu, press Escape and verify focus returns. Enter fullscreen, return and check the active tab and content.

For panels that list running and finished work, start with [UiActivityPanel](modules/ui/components/data/activity-panel/ActivityPanel.vue). Pass items with stable IDs and an `isRunning` predicate. The feature supplies row content and handles stop requests. [Tasks](app/components/tasks/Pane.vue) also clears its own workflow list when the panel emits `clear`. Key the panel by session so reused item IDs start with fresh expansion state.

### Build a dialog

Use [UiModal](modules/ui/components/overlay/modal/Modal.vue) for a custom shell with a backdrop, focus containment and a closing transition. Bind `open` and `label`. Handle `dismiss` in the owner. The [environment editor](app/components/environment/Modal.vue) uses the dismissal source to go back one level on Escape. The [search dialog](app/components/search/Modal.vue) uses `initial-focus="first"` to start typing immediately.

For a form, set `as="form"` and handle `@submit.prevent`. Keep the draft and success action with the creator. [useFormSubmission](app/composables/forms/useFormSubmission.ts) guards concurrent submits and exposes the pending state and failure. See the [extension form](app/components/extensions/Add.vue) for validation and retry.

### Extend the shared kit

Nuxt registers each primitive as `Ui<Filename>`. Import public types such as `PanelControls` from [the kit's type entry point](modules/ui/types.ts). Group each primitive with its examples and interaction tests under `modules/ui/components/<role>/<kebab-name>/`. The [architecture tests](test/uiArchitecture.test.ts) check for duplicate names and verify that the category, title and component in each story match its directory. Use [Panel stories](modules/ui/components/layout/panel/Panel.stories.ts) as a starting point for narrow layouts.

## Feature boundaries

Nuxt resolves component names from their paths. For example, `app/components/issues/Frame.vue` renders as `IssuesFrame`. Pages assemble frames. A frame owns route selection and composes the domain views. Shared presentation lives in `modules/ui`, with the `Ui` prefix reserved for local primitives and `U` for upstream Nuxt UI.

The [ESLint rule](scripts/feature-imports.mjs) checks explicit imports between sibling component directories, including Nuxt aliases and relative paths. Use a common parent for composition and domain types for shared contracts.

Keep feature hooks under `app/composables/<domain>/useSubject.ts`. Nuxt scans one domain directory below `composables` and exposes the same names across the app. Use a unique hook name, even across directories. Explicit imports in tests and non-Nuxt code include the domain. Put pure calculations under `app/lib/<domain>`.

Use the domain's Pinia store for reads and mutations. The stores module discovers `app/stores/**/*.store.ts`. Session streams and their recovery lifecycle belong to the session store. Use the connection store's version to invalidate a view when switching servers. Keep desktop and editor bridges under `modules/platform` and translation helpers under `modules/locales`.

Run `pnpm storybook` for the component explorer or `pnpm storybook:build` to generate a static copy under `.cache/storybook-static`. The toolbar switches between the light and dark application themes.
