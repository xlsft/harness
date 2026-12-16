# Transcript tool output

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/transcript/tool)

![Tool output and actions. Opening a row and moving a running command to the background use separate controls.](architecture.svg)

[Shell](../../../../../../packages/legacy/web/app/components/transcript/tool/Shell.vue) represents a command submitted from the composer. [Call](../../../../../../packages/legacy/web/app/components/transcript/tool/Call.vue) renders model tool activity, including Bash. Each owner decides when output starts folded and which actions the current session supports.

## Output boundaries

[OutputToggle](../../../../../../packages/legacy/web/app/components/transcript/tool/OutputToggle.vue) binds the open flag and exposes the expanded state through a labeled 24-pixel icon button. [Output](../../../../../../packages/legacy/web/app/components/transcript/tool/Output.vue) draws highlighted lines, scrolling and the streaming caret. Plain tool output keeps the caret on the last line. Shell requests a trailing line break before its slot appends stderr, failures and the localized truncation notice. Preserve empty lines when changing highlighting.

## Keyboard and actions

Bash places its disclosure, background action and Stop in sibling buttons. The disclosure owns the expanded state and focus outline. Remote sessions omit the background action. Activating Stop keeps the current view open. The [interaction tests](../../../../../../packages/legacy/web/test/transcriptOutput.test.ts) check action boundaries, terminal whitespace, folding, status and remote behavior.

[useToolHeader](../../../../../../packages/legacy/web/app/composables/transcript/useToolHeader.ts) supplies grouped rows and standalone cards with labels, timing, background eligibility and the command lock. Run in background sits beside disclosure so activating one cannot activate the other. [useToolCall](../../../../../../packages/legacy/web/app/composables/transcript/useToolCall.ts) selects one body and resolves terminal, Show and IDE read targets. A grouped Show keeps its Open button inside the body. MCP input and output share one rendering loop.

Call renders a shared header for Bash and other tools. Only Bash makes the label a disclosure button. Output owns the token loop, line breaks and streaming cursor for user shell, command and general output. [toolOutput](../../../../../../packages/legacy/web/app/utils/toolOutput.ts) strips terminal codes and separates Bash notes without tokenizing plain output. Grep splits on literal patterns once per line. Web results resolve each host once and share favicon fallback per host.
