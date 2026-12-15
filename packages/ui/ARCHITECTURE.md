# Harness UI architecture

Start with the feature that owns the interaction. Its guide links the view to the composable, store and regression tests. The [development guide](README.md#development) covers running Nuxt and selecting a transport.

```mermaid
flowchart TD
  App[app.vue] --> Host[Platform adapters]
  App --> Session[Session store]
  Page[Page or frame] --> View[Feature components]
  View --> Kit[Shared Ui controls]
  View --> Scope[Feature composables]
  Scope --> Host
  View --> Stores[Domain stores]
  Scope --> Stores
  Stores --> Session
  Session --> RPC[Mock or connected transport]
```

The arrows show dependencies. A domain store gets its client from the active session. Generated contracts live in [app/gen](app/gen). Components submit named operations and receive data. The UI kit accepts typed inputs and emits intent.

## Find the owner

| Change | Start here |
| --- | --- |
| Shared panel, control or interaction | [UI kit](modules/ui/ARCHITECTURE.md) |
| Sidebar grouping, badges or pins | [Application sidebar](app/components/app/ARCHITECTURE.md) |
| New session, model policy or group menu | [Sessions](app/components/session/ARCHITECTURE.md) |
| Drafts, files and model favorites | [Composer](app/components/composer/ARCHITECTURE.md) |
| Change review and threads | [Diff](app/components/diff/ARCHITECTURE.md) |
| Board selection and folder bindings | [Issues](app/components/issues/ARCHITECTURE.md) |
| Skill, plugin or connector inspection | [Extensions](app/components/extensions/ARCHITECTURE.md) |
| Settings access and drafts | [Settings](app/components/settings/ARCHITECTURE.md) |
| Provider editing, previews or user administration | [Connections](app/components/settings/connections/ARCHITECTURE.md), [imports](app/components/settings/import/ARCHITECTURE.md), [users](app/components/settings/users/ARCHITECTURE.md) |
| Profile switching and authentication | [Account](app/components/account/ARCHITECTURE.md), [desktop](app/components/desktop/ARCHITECTURE.md), [web](app/components/web/ARCHITECTURE.md) |
| Connection changes, replay and stream cleanup | [Domain stores](app/stores/ARCHITECTURE.md) |
| Native shell, browser requests and editor integration | [Platform](modules/platform/ARCHITECTURE.md) |

## Choose the lifetime before adding state

A form owns its editable draft. A composable owns resources tied to a mounted feature. A store owns shared snapshots that survive navigation. A platform adapter owns host-specific I/O. For a delayed response, identify everything that can change while it is in flight. A card ID can survive a server switch, and a folder can be edited and changed back. Test both stale success and stale failure.

[Nuxt](nuxt.config.ts) discovers composables one directory below `app/composables`. Keep pure calculations and domain logic under `app/lib`. Follow the [package rules](AGENTS.md) and the [kit rules](modules/ui/AGENTS.md). When moving an operation, update the owning module's guide and its test links. Unresolved behavior belongs in the [review list](../../docs/ui-inactive-actions.md).
