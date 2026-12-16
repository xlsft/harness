# Editor terminal events

![TerminalWatcher coordinates Shell start, Shell end, Stream end, Window disposal. Command output can drain before or after its exit event. Match both by execution identity.](architecture.svg)

[Activation](../../packages/extensions/vscode/src/extension.ts) passes the VS Code window to [TerminalWatcher](../../packages/extensions/vscode/src/editor/terminal.ts) and registers disposal. The watcher captures commands only when the shell reports them. It strips terminal control sequences and keeps the last 32,768 characters.

## Completion order

The watcher subscribes once to command starts and exits. A command that finishes before the output stream closes retains its exit status. If the stream closes first, the watcher waits up to one second for the status and then publishes with an unknown exit code. Late output cannot overwrite a newer completion. Disposal cancels the fallback and drops pending results.

Run `pnpm typecheck` and `pnpm test` in `packages/extensions/vscode`. The [terminal tests](../../packages/extensions/vscode/test/unit/terminal.test.ts) inject a window event source so both event orders can be exercised without an editor.

## Proposed edits

[DiffController](../../packages/extensions/vscode/src/editor/diff.ts) associates cancellation with the pending request instance. Answering, dismissing or failing to open the editor detaches its abort listener. A late disconnect or failure cannot remove another request that reuses the same ID. A request cancelled before opening returns dismissed. [Controller tests](../../packages/extensions/vscode/test/unit/diff.test.ts) simulate command completion and cancellation without an editor process.
