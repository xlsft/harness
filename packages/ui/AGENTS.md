# Agents project contribution rules

## GRASP

Code is laid out by GRASP roles.

- **Information expert / controller is the store.** The module's store knows everything about its data and its API. Components read through store methods and never know API addresses, endpoints or query syntax.
- **Creator.** The component that assembles a new entity holds the request model and hands its fields to child components via `v-model`. Children are not creators: they write into their own model and emit only derived values (a price, an extreme) — never the model itself.
- **Mediator.** An entity composed of other entities (a worker group, a target group) that is later plugged into a creator. A mediator must be usable in several creators unchanged.
- **Low coupling / self-sufficiency.** Every entity works standalone: if the store is empty, it loads its own data with top-level `await`; it owns its modals, calls its own mutations, shows its own notifications. No emit chains "row → table → page". The only mandatory dependency of a component is its module store.
- **Protected variations.** Backend data structures are used exactly as they arrive. Contract types are fixed: never changed, extended, wrapped or duplicated with own interfaces. Backend fields keep their names everywhere — no second name for one entity. Fields the backend omits are read as their zero values (`0`, `false`, empty list), never patched into a different shape. All types come from the backend — forms and request models included. An own type appears only where no backend type exists (a status map like `Record<ProtoType, { label: string }>`), and a type needed in one place is written in place. Store objects are never mutated — a form works on a deep copy. When the contract changes, the generated file changes and TypeScript points at every place to fix.

## Naming

- Names are short but expressive — ideally one word. A name like `lint-staged` is already too verbose for our own code: if a second word does not add meaning, it goes.
- This applies to everything: files, folders, functions, variables, stores, branches, css tokens.
- File names follow the same rule, including temporary files and test fixtures. Use a short subject and separate the role with a dot when it adds meaning. For a store, use `iori.store.ts`. Names such as `ioriModuleProbe.ts` are invalid. Keep Vue component names in PascalCase prefferably in 1 word like `Icon.vue`.
- Constants follow the same brevity, plus the mandatory namespace prefix: `THING_DEFAULT`, not `THING_DEFAULT_VALUE_FOR_INIT`.
- snake_case only where it is truly unavoidable and nothing else expresses the name — `SCREAMING_SNAKE_CASE` constants and env vars. Everywhere else follows the language conventions (camelCase, PascalCase for components and types).
- Use verb-first naming for functions and methods. Start with the action and add the subject when it clarifies the call. Use `create` to build a value or view (`createPlacements`, `createPlaceholder`, `createCursorArea`), `define` to declare a configuration or contract (`defineConfig`), `use` for Vue composables (`usePopup`, `useControlIcons`), and `resolve` to derive a result from inputs (`resolvePosition`). Choose the verb that describes the actual work. A factory that builds a story area still uses `create` when it holds reactive state internally. A short verb such as `open` is enough when the receiver makes the subject clear. Keep utility filenames short and subject-based.
- Functions never stay a loose set: they group into a `methods` object, nested by meaning (`methods.write.registry()`). A single function may stay a named function.
- Types follow the same grouping: one namespace per module, named after it (`RPC.Options`) — loose suffixed interfaces (`ModuleOptions`, `DescriptorRef`) are not written.

## Components

`<script setup lang="ts">`, declarations in this order: imports and types, props/emits/models, composables and stores, template refs, data, state, methods, computed, init (watchers, hooks).

- Type everything with generics: `defineProps<{…}>()`, `defineEmits<{…}>()`, `defineModel<T>()`. Every `ref`, `computed`, `useTemplateRef`, `useAsyncData`, `useState` has an explicit type argument. Never runtime `PropType` props.
- UI state lives in one `const state = ref<{…}>({})`. Flags and strings are optional and start absent — never `false`/`''`; switching off sets `undefined`. Form data lives in its own typed ref, not in `state`. Numbers with real meaning (index, scale) are explicit.
- Functions live in `const methods = {…}`, nested by meaning (`methods.zoom.at()`). A single method may be a named function.
- A computed used once is never written — the expression goes straight into the template, so the script block stays clean.
- A type used once is never written either: `type SomeType = { data: boolean }` existing only to build `type Parent = Record<PropertyKey, SomeType>` is forbidden — the shape is inlined. A named type exists only when several places use it or it describes something exported.
- A method that only calls one function is never written — the call is made directly (`@click="store.refresh"`, not a wrapper that calls it).
- A variable or constant used once is never written — the value is inlined. A named constant exists for repeated use or when the name itself carries meaning (a threshold, a limit).
- Display variants are one string prop (`variant="compact"`), not a set of booleans. Boolean props are only for truly independent flags.
- `watch` is for side effects on change; a derived value is always a `computed`. A watch that only copies one ref into another is forbidden.
- Props are never destructured — that loses reactivity. The script reads `props.x`, the template reads the prop directly.
- Early return over `else` after `return` — nesting stays flat.
- No nested ternaries in the template — two levels or more become a method or `v-if` markup.
- The only empty value is `undefined`. API `null` is converted in the store.
- `await` directly in `<script setup>` when data is needed for render. `onMounted` only for DOM work.
- No `<style>` blocks. Tailwind classes only; repeated patterns become `@utility` or theme tokens in the css entry.
- No arbitrary values (`text-[15px]`, `grid-cols-[…]`) without the owner's approval — use the theme scale or a token.
- No "super components": split anything that renders several unrelated things.
- No workarounds stacked on top of a component. If a component lacks a feature, extend it (add a slot, prop or token) instead of wrapping it.
- No duplicated components. If an existing component almost fits, the missing feature goes into that component — a copied variant with a tweak is a fork that will diverge.
- Folders are entities or roles, not component types: `components/projects/`, never `components/cards/`. The file name is the component name built from its path: `components/projects/Grid.vue` is `<LocaleProjectsGrid>`.
- Reusable components with no business logic live in the ui module (`modules/ui`, `Ui` prefix); feature components live in `app/components` (`Locale` prefix) under entity folders. A feature folder never reaches into a sibling feature folder: shared UI moves to the ui module, shared logic into a store or a composable.
- A fragment needed in one place is not extracted into a component — its markup and logic stay in the consumer. Extraction happens at the second consumer.
- Duplication is preferable to an abstraction that would need branching or config flags: two simple copies read and change independently. Explicit copy-paste inside one function, though, is folded into a helper.
- Comments are not written — the code shows what it does. The rare exception is a comment explaining what is happening where the code genuinely cannot.
- JSDoc coverage outside `.vue` files is mandatory at 100% — but only for exports other code can import: every exported function, constant and type carries a JSDoc block (what it does, params, returns), so hovering at the use site explains it. A file whose export only the framework consumes (`nuxt.config.ts`, `app.config.ts`) needs none.

## UX

- Every action has a visible response: the control that triggered it shows loading and is disabled while in flight, and the outcome arrives as a notification or a visible state change. No silent clicks.
- Every async view designs three states: loading (skeleton or spinner in place, without layout jumps), empty (an explanation and the next step, not a blank area), error (a translated message and a way to retry).
- Semantic HTML first: `<button type="button">` for actions, `<a>` for navigation — never a `div` with `@click`. Aria attributes only where semantics are not enough.
- Everything works from the keyboard: visible focus, logical tab order, Escape closes overlays, focus is trapped inside a modal and returns to the trigger on close.
- Inputs have visible labels (a placeholder is not a label), errors sit next to their field, and validation fires on blur, not on every keystroke.
- An unavailable action is disabled with an explanation (a tooltip), not hidden — hiding is only for gated features. A tooltip on a disabled control goes on a wrapper: a disabled button fires no events.
- Destructive actions look destructive (color, wording) and sit away from the primary action.
- Everything clickable has hover, focus and active states and a comfortable hit area.
- Mobile-first: the narrow layout is the base, wider breakpoints extend it. Check the result at a phone width and at a desktop width before calling it done.
- Color is never the only carrier of meaning — an icon or text duplicates it; contrast stays readable in both color modes.
- Text overflow is designed: long names truncate with a tooltip or wrap, they never break the layout.

## Data

Shared UI state of several sibling components lives in a store, not in props or emits.

Components never build API calls themselves. Every request is a named method of the store; the store's client is not reached around it. Mutations are called by the component that owns the action, errors are caught and shown to the user as a translated notification — never as a raw backend response.

After a successful mutation the UI is refreshed through events, not timer polling. Values the backend can provide (defaults, limits, bounds) are never hardcoded; a constant is acceptable only as a fallback with `FALLBACK` in its name.

## Stores

Stores are Pinia setup stores. Declaration order matches a component's: `api` client, private service `state`, data refs, `methods` (spread on return). Every ref and `api` is returned as `Readonly<typeof x>` — nothing writes into a store from outside.

- A **stateful** method makes the request, writes the result into a store ref and returns it; the component then reads the data from the store, not from the response. A **stateless** method writes nothing (helpers, dictionaries, checks).
- Reference data is cached behind an `initialized` flag in the service state; re-reading passes `{ force: true }` as an options object, never a positional boolean.
- Races are handled, not hoped away: a request counter in state (the response is written only if its number is still current), an `AbortController`, or dedupe of parallel calls through a shared promise keyed in state.

## Scenarios

### Create

- The create page is a **creator**: it holds the typed `request` model and hands its fields to child components via `v-model` (several values — named models). Children are not creators: they emit only derived values back, never the model.
- A child that edits one part of the entity is self-sufficient: it loads its own reference data, sets the default when its model is empty, and takes defaults and bounds from the API, not from constants.
- One `methods.submit`: a re-entry guard as the first line (before validation) → validation → mutation through the store → notification + event → navigation. The guard resets in `catch`, not in `finally` — after success the page navigates away.
- A form with a paid or destructive action is not submitted by Enter.

### Read

- The entity under a route param is loaded by the module's frame only; everything below reads it from the store. Every other component loads its own data with top-level `await`.
- The frame owns the loading state (`Suspense` + loader) and the not-found screen.
- A list loads whole; search, sort and pagination run on the client.
- Freshness comes from events (backend and tab), never from polling. The one allowed timer is stats refresh, and its interval is a store constant.

### Update

- The edit form is a copy of the store entity plus a normalized "before" snapshot; "changed" is a deep comparison of the two.
- Submit sends only what changed, after a plain confirmation modal.

### Delete

- The component that owns the action owns its modals (a table row owns its row's modals): visibility is a `defineModel<boolean>()` held in the owner's `state`, the only emit is `submit` without data, and on error the modal stays open.
- Destructive deletion is confirmed by typing the entity's name, next to a warning alert.
- After success: event + notification. No emit chains upward.

### Prices and limits

- Prices are computed by the API, never on the frontend: no period math, no multiplying by quantity — the backend returns every figure needed. Recalculation is debounced, and a stale response is dropped (request counter or `AbortController`). On a failed calculation show nothing, not 0.
- Limits are checked by the store through async predicates. The limit state is an alert + a disabled button with a tooltip + an `N/M` counter; a limit number in text comes from data, never a literal.

## Never

- `provide` / `inject`. Shared data lives in a store.
- `reactive`, and separate `ref`s for UI flags — one `state` object instead.
- `.then()` / `.catch()` chains — `async/await` only. A `catch` exists only to handle: a notification, a state reset, branching by error code. An empty `catch`, a `catch` that just logs or rethrows as-is, and defensive code against an "unexpected" backend response are forbidden.
- `window.open()` — use `<a target="_blank">` or a link utility.
- Constants for values the backend can provide (defaults, limits, bounds) — a constant is acceptable only as a fallback with `FALLBACK` in its name.
- Loose constants. Constants of one subject share one namespace prefix: `THING_SOME_DEFAULT_VALUE`, `THING_OTHER_DEFAULT_VALUE`, where `THING` is the namespace.
- Any language other than English in code comments, commit messages, MR/PR titles and descriptions, branch names and identifiers — all of them are English only.

## Canon, tail, direction

The rules in this file are the canon. Existing code that does not follow them is a tail: it works, but it is not an example — never copy it. When the nearest analog contradicts this file, the file wins: write the new code by the canon instead of propagating the tail.

## Development pipeline

1. Start from a fresh branch off `main`. Allowed branch names: `feat/<name>`, `fix/<name>`, `refactor/<name>`, `chore/<name>` — no other prefixes. Never commit to `main` directly.
2. Before writing code: find the nearest analog in the current codebase and read it whole (a tail is not an analog). Decide the component's role first — the role determines where it lives and how it is named.
3. While writing, follow the canon above. First-render data loads with top-level `await`; the component must work even if nobody loaded anything before it.
4. Before every commit, both checks must pass with zero errors and zero warnings:
   - `pnpm lint` (stylelint + eslint)
   - `pnpm typecheck` (vue-tsc)
5. Commits are atomic: one logical change per commit, down to a single function. The message follows commitlint (conventional commits) — the `commit-msg` hook rejects anything else.
6. Push every commit to the feature branch right away. Two commits in a row without a push are forbidden.
7. Self-check before finishing: UI state in a single `state`, form data in its own ref, all functions in `methods`, every `ref`/`computed` explicitly typed, empty means `undefined`.
8. Everything lands in `main` through an MR/PR — squash-merged, with the branch deleted after the merge. The MR/PR title always equals a commitlint-conformant commit message (it becomes the squashed commit).
9. The MR/PR description follows this format:

```
# Problem

- first problem
- second problem

# Solution

- first solution
- second solution

# Availability

<for example: Changes would be <available for every user / only for developers / specific group> in <section/module/modal name>>
```

## UI component stories

For every UI kit component, read the corresponding Nuxt UI documentation and reproduce every Usage and Examples scenario in the colocated Storybook file. Adapt examples to IORI components and themes. Check both themes and interaction paths. Document any upstream example that requires a newer Nuxt UI version and revisit it on upgrade.

When an example depends on a visual component the kit does not have yet, reserve its slot with the shared labelled Storybook placeholder. Do not invent a substitute or import the missing widget directly from Nuxt UI.
