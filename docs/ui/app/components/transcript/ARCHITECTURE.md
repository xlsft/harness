# Transcript viewport and message actions

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/transcript) · [Tool output](tool/ARCHITECTURE.md) · [Approval cards](request/ARCHITECTURE.md)

![Transcript viewport and actions. Each transcript owns its scroll position and resolves chapter jumps within its own rows.](architecture.svg)

[Frame](../../../../../packages/legacy/web/app/components/transcript/Frame.vue) connects the active session to message actions. It watches for browser navigation and new session references.

[useTranscriptActions](../../../../../packages/legacy/web/app/composables/transcript/useTranscriptActions.ts) binds commands to the displayed session. A queued message forks the entire conversation with a draft. A read message forks before that message. A completed turn forks before the following prompt. Copy, retry and speech resolve the same [turn boundaries](../../../../../packages/legacy/web/app/lib/session/turn.ts) across paged history. Session changes and unmounts stop playback.

[Delivery rules](../../../../../packages/legacy/web/app/lib/session/delivery.ts) distinguish queued and held messages from those already in transit. The bubble style, queue count and action buttons all use the same waiting predicate. The same interrupt marker check decides whether to render a stop marker and hide the action row.

[useTranscriptViewport](../../../../../packages/legacy/web/app/composables/transcript/useTranscriptViewport.ts) owns the reverse scroll container, paged history, pinned plan and chapter jumps. It reveals 120 blocks at a time within 800 pixels of the history edge. The latest edge has a separate 120 pixel threshold. Independent session, message and queue signals preserve the reading position during assistant output and bring locally queued messages into view.

[Chapters](../../../../../packages/legacy/web/app/components/transcript/session/Chapters.vue) emits the selected ID. The viewport expands only its mounted transcript and checks session identity after rendering before scrolling. [Regression tests](../../../../../packages/legacy/web/test/transcriptCluster.test.ts) cover independent containers and changes during navigation.
