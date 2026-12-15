# Audit logs and cursors

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/audit)

![A filter edit retires old pages immediately. A server change reloads visible lists.](architecture.svg)

[Frame](../../../../../../packages/ui/app/components/settings/audit/Frame.vue) captures a copy of its filters for each query. [Mcp](../../../../../../packages/ui/app/components/settings/audit/Mcp.vue) translates the all-actions option into an empty filter. [Decisions](../../../../../../packages/ui/app/components/settings/audit/Decisions.vue) submits a session ID on demand and filters outcomes locally. Each section provides a reader to [useAuditLog](../../../../../../packages/ui/app/composables/settings/useAuditLog.ts).

| Trigger | Effect |
| --- | --- |
| Edit event filters | Retire the cursor and rows synchronously. Start the first page after 250 ms without another edit. |
| Request more | Append only when a cursor exists and no page is pending. A failed page can be retried. |
| Collapse, reconnect or dispose | Retire the current request. Clear the timer. Only visible sections fetch again. |
| Export | Capture the current filters independently. Export has its own pending state and error. |

[Tests](../../../../../../packages/ui/test/settings/auditLog.test.ts) cover old replies, server changes, delayed filters and duplicate pagination.
