# Terminal replay and rendering

![Terminal replay and rendering. The view owns the connection. The renderer releases its own observers and subscriptions.](architecture.svg)

[UI architecture](../../../ARCHITECTURE.md) · [Panel host](../pane/ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/terminal)

View owns the connection. [Emulator](../../../../../packages/legacy/web/app/components/terminal/Emulator.vue) binds its host to [useTerminalScreen](../../../../../packages/legacy/web/app/composables/terminal/useTerminalScreen.ts), which loads xterm and fonts, maps appearance and opens links through the desktop adapter. A fresh attach clears queued replay before rendering. Closing the pane releases input, resize and title subscriptions, the observer and pending animation frame. Only xterm disposal waits for the initial viewport tick. [Renderer tests](../../../../../packages/legacy/web/test/terminalEmulator.test.ts) cover early replay and cleanup.

See [socket ownership](../pane/ARCHITECTURE.md#streaming-connections) for ticket renewal and retry timing.

[useTerminalTabs](../../../../../packages/legacy/web/app/composables/terminal/useTerminalTabs.ts) watches connection version, session identity and remote status synchronously. Changing clients invalidates tab selection and pending requests even when both clients use the same IDs. A delayed empty list cannot start a shell on the replacement connection and a stale tab cannot close a shell there.

The [terminal store](../../../../../packages/legacy/web/app/stores/terminal.store.ts) runs creation and listing through session recovery on the original client. Tabs keep the generated terminalId. Closing a tab calls killTerminal on the active connection. A connected pane resizes through its socket. The [socket adapter](../../../../../packages/legacy/web/app/lib/terminal/connect.ts) renews tickets and translates a missing terminal into a permanent stop.
