# TypeScript SDK

Keep src/index.ts the public entry. Separate protocol types, argument serialization and process lifetime. Preserve dependency-free Node execution and the published file list. Keep public names and the exact headless JSON fields from docs/protocol/headless.md. Preserve message order, drain queued messages on close and release process resources on every exit. Test argument mapping, stream completion, errors and cancellation with pnpm test.
