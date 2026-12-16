# Side chat selection and streams

![Side chat selection and streams. Drafts belong to tabs. A late list cannot restore a removed tab.](architecture.svg)

[UI architecture](../../../ARCHITECTURE.md) · [Panel host](../pane/ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/sideChat)

[useSideChat](../../../../../packages/ui/app/composables/sidechat/useSideChat.ts) binds a controller to one local session and connection. Replacing or disposing the pane retires focus and close callbacks. [SideChatController](../../../../../packages/ui/app/lib/sidechat/controller.ts) owns per-tab drafts, selection and answer streams. The first question, model and effort actions share one initial tab request. Late list responses preserve new tabs and exclude removed ones. See [controller tests](../../../../../packages/ui/test/sidechat.test.ts) and [pane tests](../../../../../packages/ui/test/sideChatPane.test.ts).

The [controller](../../../../../packages/ui/app/lib/sidechat/controller.ts) creates a tab when the user chooses a model or effort without an active tab. Later choices update the current tab.

A final side chat answer releases its stream immediately. Delayed stop responses, errors and cleanup from that question cannot cancel or overwrite the next answer in the same tab.

The [side chat store](../../../../../packages/ui/app/stores/sideChat.store.ts) selects a single session transport for both the answer stream and the generated AgentService commands. A stop request may cancel only the original stream handle. Deleting a tab cancels its stream before asking the same client to remove the chat.
