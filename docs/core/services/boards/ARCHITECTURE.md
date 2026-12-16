# Visible card relations

![Board service coordinates listCards, enrich, Linked endpoints, Card response. A shared card must never reveal a private related card to a reader without access.](architecture.svg)

[Board operations](../../../../packages/server/src/services/boards.ts) apply [project access levels](../../../../packages/server/src/services/projects.ts) when selecting cards. A nonempty list can still have no relationships. In that case enrichment skips the second access lookup. When a relation exists, the service checks visibility for its endpoints before returning IDs, keys or titles. A link from a personal card to a shared one can therefore appear for its owner and stay hidden for another reader.

The [service regression](../../../../packages/server/test/board-relations.test.ts) exercises the no-link path, the inverse blocking relation for the owner and a reader with access only to the shared card. It runs on an in-memory database with `pnpm exec vitest run test/board-relations.test.ts` from `packages/server`.
