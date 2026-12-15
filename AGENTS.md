# Harness development

Read the nearest package instructions too. These rules govern new and migrated code. A legacy implementation that conflicts with them is migration work, never a precedent.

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
