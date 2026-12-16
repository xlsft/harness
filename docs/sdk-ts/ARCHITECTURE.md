# Headless session delivery

![Session coordinates buildArgs, Line reader, next and iteration, Process close. Concurrent readers share a single ordered stream. A message goes to the oldest waiting reader.](architecture.svg)

The [public entry](../../packages/legacy/sdk-ts/src/index.ts) exposes session creation, the argument builder and [protocol types](../../packages/legacy/sdk-ts/src/protocol.ts). The [headless protocol](../protocol/headless.md) defines flags and wire fields. Keep process supervision in [Session](../../packages/legacy/sdk-ts/src/session.ts) and serialization in [buildArgs](../../packages/legacy/sdk-ts/src/args.ts).

## Message order and termination

[MessageQueue](../../packages/legacy/sdk-ts/src/message.queue.ts) uses the same FIFO implementation for pending readers and buffered messages. When the outgoing batch empties, the next batch is reversed once. Removing each oldest entry then uses an array pop. This keeps the full drain linear and releases references as each item is read.

If the client exits while stdout still contains messages, Session waits for the line reader to close. Buffered messages precede end of stream or failure. A failed spawn rejects pending readers. A nonzero exit without a result includes the retained stderr tail in the error. A delivered result remains readable.

Run `pnpm test` in `packages/legacy/sdk-ts`. The [queue tests](../../packages/legacy/sdk-ts/test/message.queue.test.ts) cover interleaved operations and terminal behavior.
