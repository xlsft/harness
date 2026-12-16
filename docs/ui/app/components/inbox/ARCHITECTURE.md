# Inbox subscriptions and paging

[UI architecture](../../../ARCHITECTURE.md) · [Inbox page](../../../../../packages/legacy/web/app/components/inbox/Page.vue) · [Regression tests](../../../../../packages/legacy/web/test/inbox.store.test.ts)

![Inbox subscriptions and paging. Each watch retires its callbacks before waiting to reconnect.](architecture.svg)

[Page](../../../../../packages/legacy/web/app/components/inbox/Page.vue) owns the group filter and virtual list. It starts the [inbox store](../../../../../packages/legacy/web/app/stores/inbox.store.ts) on mount and stops it on unmount. Session navigation selects a conversation.

[useInboxActions](../../../../../packages/legacy/web/app/composables/inbox/useInboxActions.ts) offers shortcuts for the first request. Competing answers share a session and request lock. Read status, interruption and other rows stay independent. The connection version retires old buttons and late feedback. [Action tests](../../../../../packages/legacy/web/test/inbox.actions.test.ts) cover overlapping operations, eligibility and reconnects.

[watchInbox](../../../../../packages/legacy/web/app/lib/inbox/subscription.ts) refreshes all groups before each watch. When a stream ends, its callbacks retire immediately. The [shared delay](../../../../../packages/legacy/web/app/lib/poll.ts) waits two seconds before reconnecting. Stopping the page, replacing the connection or disposing Pinia cancels the delay and subscription.

The store applies stream changes immediately and buffers them for the current read. A full refresh supersedes pagination. Replaying buffered changes after the last group prevents a delayed page from restoring a removed row or stale count. [Inbox types and operations](../../../../../packages/legacy/web/app/lib/inbox/types.ts) define group order and merge rules.
