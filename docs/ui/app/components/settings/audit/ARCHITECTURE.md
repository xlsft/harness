# Audit logs and cursors

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/audit)

![Audit query ownership. A page belongs to one connection and filter revision. Failed pages remain retryable.](architecture.svg)

[Frame](../../../../../../packages/legacy/web/app/components/settings/audit/Frame.vue), [Mcp](../../../../../../packages/legacy/web/app/components/settings/audit/Mcp.vue) and [Decisions](../../../../../../packages/legacy/web/app/components/settings/audit/Decisions.vue) render rows, labels and disclosure controls. In [useAuditLog](../../../../../../packages/legacy/web/app/composables/settings/useAuditLog.ts), useAuditEvents takes independent filter snapshots for paging and CSV export. useMcpAudit converts the all-actions option into an empty filter and requests 50 rows per page. useAuditDecisions submits a trimmed session ID on demand and narrows the result locally. All three share visibility, connection and cursor handling.

| Trigger | Effect |
| --- | --- |
| Edit event filters | Retire the cursor and rows synchronously. Start the first page after 250 ms without another edit. |
| Request more | Append only when a cursor exists and no page is pending. A failed page can be retried. |
| Collapse, reconnect or dispose | Retire the current request. Clear the timer. Only visible sections fetch again. |
| Export | Capture the current filters independently. Export has its own pending state and error. |

[Tests](../../../../../../packages/legacy/web/test/settings/auditLog.test.ts) cover old replies, server changes, delayed filters and duplicate pagination.

[useAuditEvents](../../../../../../packages/legacy/web/app/composables/settings/useAuditLog.ts) clears the previous success notice when a CSV submission acquires the lock, keeping feedback scoped to the latest attempt.
