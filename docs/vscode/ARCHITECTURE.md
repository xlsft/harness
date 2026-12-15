# Editor terminal events

![TerminalWatcher coordinates Shell start, Shell end, Stream end, Window disposal. Command output can drain before or after its exit event. Match both by execution identity.](architecture.svg)

[Activation](../../packages/vscode/src/extension.ts) passes the VS Code window to [TerminalWatcher](../../packages/vscode/src/editor/terminal.ts) and registers disposal. The watcher captures commands only when the shell reports them. It strips terminal control sequences and keeps the last 32,768 characters.

## Completion order

The watcher subscribes once to command starts and exits. A command that finishes before the output stream closes retains its exit status. If the stream closes first, the watcher waits up to one second for the status and then publishes with an unknown exit code. Late output cannot overwrite a newer completion. Disposal cancels the fallback and drops pending results.

Run `pnpm typecheck` and `pnpm test` in `packages/vscode`. The [terminal tests](../../packages/vscode/test/unit/terminal.test.ts) inject a window event source so both event orders can be exercised without an editor.
