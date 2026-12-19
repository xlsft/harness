# Harness development

Read the nearest package instructions too. These rules govern new and migrated code. A legacy implementation that conflicts with them is migration work, never a precedent.

## TypeScript and UI scope

Read and apply the complete [dashboard contribution rules](packages/legacy/web/AGENTS.md) for every TypeScript and UI change in this repository, including tests, tools, the SDK and the editor extension. Apply the framework-specific sections to their corresponding framework. Read the package instructions for local ownership, integration and checks.

Harness uses Nuxt's path-derived component names such as SessionHeader for feature components. Keep MDC Prose components global. The shared kit uses the Ui prefix. The dashboard examples use the IORI project names. Preserve the existing PR branch for in-progress work.

- Keep generated contracts in packages/legacy/web/app/gen. Use generated messages directly, including nested messages, enums and bigint fields. Use the generator's request or initializer type for forms. Do not copy fields into view records, strip metadata with mapped types or maintain parallel contract aliases. Derive labels at the display site.
- Keep app.vue responsible for bootstrapping. modules/rpc/runtime owns the connected transport, modules/platform owns host bridges, modules/locales owns translation and modules/stores registers Pinia. Scripted backend responses belong exclusively in test/fixtures. Resolve the active service inside the owning store for each action.
- Keep required stream heartbeats, reconnect recovery and protocol timers in their owning service. Invalidate reads when the connection changes. Preserve explicit presence, including a protocol null that requests deletion.
- Translate copy with tt and failures with the domain error mapper. Run the UI localization check, affected Nuxt builds and integration checks for changed host boundaries.

## Architecture

- Identify the owner of a change before editing. Read the closest compliant implementation, its callers, tests and contracts. Organize directories by entity or responsibility. Keep entry points small and dependencies directed toward the contract.
- Give each operation to the object that owns its data. The creator owns the request. A mediator composes entities for reuse. Keep reusable UI independent of features and keep transport details behind named domain operations.
- Preserve wire names, optionality, presence semantics and generated types. Use the generator's request types. Never edit generated output, shadow a contract with a second interface or mutate a shared object in a form. Keep genuinely local view state local.
- Keep process, browser, editor and network dependencies at their boundaries. Handle cancellation, reconnects, concurrent readers and stale responses. Preserve ordering, backpressure and cleanup of long-lived streams.
- Keep examples, test fixtures and evaluation inputs faithful to the behavior they exercise. Never refactor a task's input as production code.

## TypeScript

- Use short subject names and dotted roles such as session.store.ts. Use PascalCase for types and components, camelCase for values and verb-first functions. Group constants by subject with a SCREAMING_SNAKE_CASE prefix. Use create for construction, define for declarations, use for composables and resolve for derivation.
- Group related actions under methods by responsibility. A single action can be a named function. Group related local types under the module namespace. Inline single-use local shapes and trivial expressions. Keep meaningful names for limits and invariants.
- Use early returns and async/await. Handle failures where recovery, reporting or a state transition is possible. Document why a platform fallback is safe. Avoid empty catches and pass-through wrappers.
- Document every importable export with JSDoc, including arguments and results where applicable. Framework-only entry points are exempt. Reserve other comments for non-obvious constraints. Use English for identifiers, comments, branch names, commits and PRs.

## Delivery

- Work on a topic branch. Keep changes atomic and independently reviewable. Separate behavior fixes from structural changes. Use Conventional Commits and follow the repository's contribution and release process.
- Push each commit to the PR branch immediately. Confirm the push succeeded before creating another commit. If it fails, resolve the failure and push the same commit before proceeding.
- Run the affected package's available lint, typecheck, tests and build checks. Add regression tests for fixes. Check consumers and integration targets when changing shared code. Never hide a failing check by weakening it.
- Preserve public APIs and user-visible behavior during restructuring. Raise ambiguous changes to product behavior with the owner.

## Release notes

- Keep one English Markdown file per GitHub Release in `releases/<tag>.md`. Include the exact version and RC suffix for published candidates. Skip standalone tags and unpublished candidates.
- When preparing a release, cover user-visible changes since the previous published release, including work from intervening tags. Update the release file as further user-visible changes land in that release PR.
- Describe what users can do, what changed and any upgrade steps. Group related changes under meaningful headings and include at least one top-level `- ` bullet. Omit commit subjects, internal refactors, tests and CI details unless they affect users.
- Commit the file before tagging. Run `scripts/release/notes.sh changes <tag>` to check the summary. The release workflow adds installation, verification and comparison details.
