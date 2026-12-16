# Simulator input and frames

![Simulator input and frames. Changing devices retires the frame stream, gestures and queued text together.](architecture.svg)

[UI architecture](../../../ARCHITECTURE.md) · [Panel host](../pane/ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/simulator)

Manual refresh and power commands share one device-list lifecycle in [useSessionSimulator](../../../../../packages/legacy/web/app/composables/simulator/useSessionSimulator.ts). A selection change switches the frame stream synchronously. Refreshing the same device reconciles boot state without replacing a healthy stream. Input and subscriptions target the same local, available, booted device.

[createSimulatorInput](../../../../../packages/legacy/web/app/lib/simulator/input.ts) converts frame coordinates to relative taps and swipes. It groups characters for 150 ms and flushes text before named keys or shortcuts. [useSessionSimulator](../../../../../packages/legacy/web/app/composables/simulator/useSessionSimulator.ts) owns that input buffer alongside the frame stream. Detaching a stream discards unfinished gestures and pending text. The pane binds the image, pointer and key handlers. Home and Lock use the same device owner.

Only the pointer that started a gesture can finish it. Pointer cancellation and lost capture release the gesture without clearing queued text. Changing devices resets both. [Simulator tests](../../../../../packages/legacy/web/test/simulatorPane.test.ts) exercise simultaneous pointers and cancellation.

The last action stays visible for four seconds. [Shared time](../../../../../packages/legacy/web/app/composables/platform/useNow.ts) releases the clock when its last reader leaves.
