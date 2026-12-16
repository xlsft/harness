# Inbox subscriptions and paging

[UI architecture](../../../ARCHITECTURE.md) · [Inbox page](../../../../../packages/ui/app/components/inbox/Page.vue) · [Regression tests](../../../../../packages/ui/test/inbox.store.test.ts)

![Inbox subscriptions and paging. Each watch retires its callbacks before waiting to reconnect.](architecture.svg)

[Page](../../../../../packages/ui/app/components/inbox/Page.vue) owns the group filter, virtual list and quick actions. It starts the [inbox store](../../../../../packages/ui/app/stores/inbox.store.ts) on mount and stops it on unmount. Session navigation remains responsible for selecting a conversation.

[watchInbox](../../../../../packages/ui/app/lib/inbox/subscription.ts) refreshes all groups before each watch. When a stream ends, its callbacks retire immediately. The [shared delay](../../../../../packages/ui/app/lib/poll.ts) waits two seconds before reconnecting. Stopping the page, replacing the connection or disposing Pinia cancels the delay and subscription.

The store applies stream changes immediately and buffers them for the current read. A full refresh supersedes pagination. Replaying buffered changes after the last group prevents a delayed page from restoring a removed row or stale count. [Inbox types and operations](../../../../../packages/ui/app/lib/inbox/types.ts) define group order and merge rules.
