# Tracker and knowledge connections

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/connections)

![Trackers or Knowledge coordinates Row.vue, Form.vue, Form.vue and SignIn.vue. The list owns authorization and refresh. A borrowed sign-in omits personal secrets.](architecture.svg)

[Trackers](../../../../../../packages/ui/app/components/settings/connections/Trackers.vue) and [Knowledge](../../../../../../packages/ui/app/components/settings/connections/Knowledge.vue) group providers by scope. Each list owns authorization, testing saved connections, enablement, removal confirmation and refresh. They pass presentation data and the permission decision to [Row](../../../../../../packages/ui/app/components/settings/connections/Row.vue). A row emits user intent and has no client of its own.

## Editing

[Form](../../../../../../packages/ui/app/components/settings/connections/Form.vue) takes the selected provider, capabilities, scope and optional saved connection. Switching the keyed editor creates a fresh draft. [SignIn](../../../../../../packages/ui/app/components/settings/connections/SignIn.vue) renders fields based on the supported methods. Add new provider fields through capabilities and the request builder before adding provider-specific markup.

- Treat saved secrets as write-only. Keep a blank replacement separate from a request to erase a credential.
- A knowledge source can borrow a tracker connection in the same scope. The draft can retain typed values when switching methods. The submitted borrowed connection must omit its own secrets.
- Saving and testing have separate pending states. The list supplies the refresh operation so the form can close after saving.

Run `pnpm exec vitest run test/settings/connectionForm.test.ts` from the UI package. At phone width, verify that Test, Change, Disable and both removal labels fit. Check OAuth and a borrowed sign-in separately.
