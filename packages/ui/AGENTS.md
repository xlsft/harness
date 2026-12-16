# Nuxt application

## Ownership

- app.vue boots the target. Pages compose frames. A frame loads the route entity once, owns Suspense, loading and missing states. Each other entity can initialize independently. Compose siblings in their common owner. Share data through domain stores, never prop forwarding, emit chains or provide/inject.
- Place feature components in app/components/<entity> using short PascalCase filenames. Nuxt derives SessionHeader from session/Header.vue. Keep MDC Prose components global. A feature cannot import a sibling's implementation. Move common presentation to modules/ui and common behavior to a store or composable.
- modules/ui owns Ui primitives. modules/rpc/runtime owns the connected transport. Scripted responses and mocks live exclusively in test/fixtures. modules/platform owns desktop, web and editor bridges. modules/locales owns translation. modules/stores registers Pinia. Keep generated contracts in app/gen. Components never access transport, RPC clients, credentials, URLs for API calls or query builders.
- Use one setup store per domain in app/stores/<entity>.store.ts. Declare client, private service state, data refs and methods in order. Return readonly data and spread methods. Stateful reads update the store, stateless queries return their result. Never expose a writable client. Cache reference data with initialized and { force: true }. Invalidate stale responses by request key, cancellation or deduplication. Invalidate on connection changes.
- Refresh through events after mutations. Preserve protocol-required heartbeats, recovery, capability polling and statistics refresh where no event exists. Centralize their intervals and cleanup in the owning service. Take limits, prices and defaults from the backend. Mark real fallbacks with FALLBACK.

## Vue

- Use script setup lang="ts". Order imports and types, props/emits/models, composables and stores, template refs, data, state, methods, computed values and initialization. Type props, emits, models, refs, computed, template refs and async data explicitly. Read props through props in script.
- Keep optional UI flags and strings in one typed state ref, absent until needed. Clear with undefined. Use explicit meaningful numbers. Keep forms in their own typed refs. Preserve contract nulls at the wire boundary. Avoid reactive and scattered flags.
- Group actions in methods. Avoid trivial forwarding, nested template ternaries and one-use computed wrappers around simple expressions. Derive with computed and use watch for effects. Await first-render data in setup under Suspense. Use mounted hooks for DOM work.
- Creators pass fields via typed v-model. Children load reference data and emit derived values only. Guard repeated submits before validation. Reset on failure and keep errors visible. Edit deep copies and compare a normalized snapshot. Submit only changes the API supports. Keep destructive actions separate, confirm deletion by name and prevent accidental Enter submission. The action owner controls its dialog, mutation, notification and refresh.
- Split unrelated responsibilities. Keep one-off fragments local. Extend existing primitives with slots, variants or tokens. Avoid duplicate components and speculative abstractions. Use Tailwind with theme tokens, no style blocks or new arbitrary values without owner approval.

## Experience and verification

- Translate copy with tt and errors through the appropriate domain mapper. Never surface raw server failures. Show pending, empty, failure and retry states. Disable pending controls and explain unavailable actions. Use semantic links and buttons, visible labels, blur validation, keyboard focus, Escape, modal focus containment and restoration.
- Check phone and desktop widths, both themes, long text, contrast and non-color cues. Preserve virtualized rendering, keyboard shortcuts and terminal behavior. Use links or platform helpers for navigation.
- Run pnpm lint, pnpm typecheck, pnpm test, node scripts/i18n-extract.mjs --check and the affected Nuxt builds. Exercise mock, web, desktop and IDE paths when their boundaries change.
