# Core development

Apply the repository rules to the Node and Nitro server. Read the closest implementation and its tests before changing a domain. Trace both HTTP and Connect consumers when they share an operation.

## Dependency direction

- `src/http` and `src/rpc` own request parsing, authentication, capability checks, contract conversion and transport errors. Only the HTTP RPC bridge and startup plugin may depend on RPC code. Neither layer issues queries. The fetch entry and startup plugin may manage database lifecycle.
- `src/services` and domain folders such as `src/auth`, `src/chat` and `src/tracker` own use cases, persistence and invariants. Keep each policy with the data it needs. Reuse the same operation from all transports. Pass identities and typed data into services. Keep request and response objects at the edge.
- `src/gateway` translates model requests, capabilities and streams. Adapters may import service types only. Keep orchestration and persistence in the owning service.
- `src/db` owns schema, migrations and connection lifecycle. `src/lib` contains small shared primitives. Both may use configuration and their own internals. Neither depends on business logic or transports.
- `src/gen` is generated from protobuf. Edit the contract at its source and run `pnpm gen`. Keep wire field names, presence and zero values intact. Preserve explicit null when a patch uses it to delete a value.
- Keep server startup and shutdown in the bootstrap and plugin entry points. Release resources on failures, disconnect and cancellation.

## Code and checks

Use short subject names, verb-first functions, explicit type imports and grouped methods for related operations. Document every importable export with JSDoc including arguments and results. Prefer async/await with meaningful error handling. Preserve permission checks and error codes across adapters. Avoid duplicate reads of the same configuration within an operation.

Run `pnpm typecheck` and `pnpm test` here. The architecture test checks import direction. Add coverage for the affected transports and error paths. Regenerate embedded migrations with `pnpm db:generate` when changing schema. Keep each commit independently reviewable.
