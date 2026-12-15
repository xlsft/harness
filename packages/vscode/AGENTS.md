# Editor extension

Keep activation and disposal in extension.ts. Own process lifetime in client, editor actions in editor, webview lifecycle in panel and message dispatch in bridge. Keep protocol.ts independent of VS Code and aligned with shared bridge fixtures. Validate messages at the boundary, dispose listeners on close and never expose host credentials to rendered content. Run pnpm typecheck, pnpm test and verify the IDE webview build.
