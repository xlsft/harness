# Message composer

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/composer)

![Composer input and actions. A token change clears old options. During IME composition the input method owns keystrokes.](architecture.svg)

[Frame](../../../../../packages/legacy/web/app/components/composer/Frame.vue) coordinates the active session and the send action. [Box](../../../../../packages/legacy/web/app/components/composer/Box.vue) owns editor interactions such as mention navigation, paste and drag events. Keep the draft editable while the UI prepares a send.

[useComposerDictation](../../../../../packages/legacy/web/app/composables/composer/useComposerDictation.ts) reads recording state and start time from the recorder. It owns the preview, waveform and the choice to cancel, insert or send. Only one stop may consume the final audio chunk. Sending waits for the field update and goes through the same guard as a typed message. Closing the composer retires pending transcription results. See the [dictation tests](../../../../../packages/legacy/web/test/composerDictation.test.ts).

## Draft lifetime

[useComposerDraft](../../../../../packages/legacy/web/app/composables/composer/useComposerDraft.ts) saves text and mode under the session ID. The ID watcher runs synchronously so a queued text edit cannot cross into the next session. Empty normal drafts can be removed. An empty shell draft still carries a mode. Presets must leave real drafts untouched.

## Files and models

[useComposerAttachments](../../../../../packages/legacy/web/app/composables/composer/useComposerAttachments.ts) owns file selection, rejected items and preview cleanup. Route new attachment entry points through this owner so preview resources follow the file list. [Models](../../../../../packages/legacy/web/app/components/composer/Models.vue) delegates favorites to [usePinnedKeys](../../../../../packages/legacy/web/app/composables/settings/usePinnedKeys.ts). Use the row key to distinguish models offered by separate engines.

Run `pnpm exec vitest run test/composerDraft.test.ts test/composerAttachments.test.ts test/settings/pinnedKeys.test.ts` from the UI package. Exercise a session switch immediately after typing and remove a file with its preview open.

## Input shared with new sessions

[useComposerInput](../../../../../packages/legacy/web/app/composables/composer/useComposerInput.ts) owns the box reference, text, files and caret placement. A pane publishes paths through `composer-attach`. The input formats mentions, clears the consumed paths and restores focus after render. Only a new prompt takes already queued paths on mount.

In an existing session the same input consumes quote replies and editor appends. [Frame](../../../../../packages/legacy/web/app/components/composer/Frame.vue) retains the session ID, reads the selected files and calls the [outbox](../../../../../packages/legacy/web/app/lib/session/outbox.ts) through Pinia. Test the handoff with `test/composerInput.test.ts` and delivery with `test/delivery.test.ts`.

## Folder mentions

[useFolderMention](../../../../../packages/legacy/web/app/composables/composer/useFolderMention.ts) uses the [shared folder picker](../../../../../packages/legacy/web/app/composables/platform/useFolderPicker.ts). A late result cannot insert a mention after the draft switches directories, even if the path changes back. Both selections use the same relative path formatter, preserve trailing whitespace and restore focus after insertion. Cancelling a native selection leaves the draft untouched. Cover these paths in `test/composerFolder.test.ts` and the path formatter in `test/composerBox.test.ts`.

## Session tools

[Tools](../../../../../packages/legacy/web/app/components/composer/Tools.vue) renders menu items from [useComposerTools](../../../../../packages/legacy/web/app/composables/composer/useComposerTools.ts). The composable filters [registered panes](../../../../../packages/legacy/web/app/lib/panes/registry.ts) by session capabilities, checks device recording support and evaluates [keep-awake availability](../../../../../packages/legacy/web/app/utils/keepAwake.ts) against the host and relay state. Opening a pane or recording picker dismisses the menu. The keep-awake action keeps the menu open and reflects the confirmed session state. Check host, relay and keyboard behavior in `test/composerTools.test.ts`.

## Turn controls

[Turn state](../../../../../packages/legacy/web/app/lib/session/turnState.ts) treats both `working` and `needs_input` as busy. [Frame](../../../../../packages/legacy/web/app/components/composer/Frame.vue) passes that decision to the message box for Stop and queue controls. [Transcript](../../../../../packages/legacy/web/app/components/transcript/Frame.vue) uses the same decision for message actions such as rewind. A Stop event targets the displayed session ID. The store owns interruption and recovery.

The [Escape shortcut](../../../../../packages/legacy/web/app/composables/accessibility/useShortcuts.ts) interrupts only while working, after menus and dialogs have had a chance to handle the key. A pending request can therefore keep Stop available without capturing Escape. Check both paths in `test/nextPromptComposer.test.ts` and `test/shortcuts.test.ts`.

## Choose a model, effort or mode

[UiPicker](../../../../../packages/legacy/web/modules/ui/components/overlay/picker/Picker.vue) positions popovers, labels the trigger and renders the current value. The [side chat](../../../../../packages/legacy/web/app/components/sideChat/Pane.vue) uses compact triggers with inline provider details. Both footers use the wide list for models and custom content for the effort slider, which owns its own accessible role. [SessionControls](../../../../../packages/legacy/web/app/components/composer/SessionControls.vue) owns the single open menu and maps agent or policy modes to the same option list. An agent with no modes hides that choice. The effort slider keeps its popover open during edits. Run `pnpm exec vitest run test/modelAvailability.test.ts test/sessionOptions.test.ts test/composerFooter.test.ts`.

## Keyboard selection

[Box](../../../../../packages/legacy/web/app/components/composer/Box.vue) keeps focus in the textarea while arrow keys move the active command or mention. The [list index helper](../../../../../packages/legacy/web/modules/ui/utils/navigation.ts) handles wrapping across available rows. Only Up and Down move the composer menu. Home and End remain text editing keys. A visible suggestion takes priority for Tab and Right at the end of the field. Enter and Tab select a menu row before the ordinary send path runs. Shift+Enter still inserts a line break.

[Search](../../../../../packages/legacy/web/app/components/search/Modal.vue) uses the same index calculation for results and scopes. It accepts horizontal arrows for scope changes only in an empty query or with Alt. Check these boundaries in `test/composerSuggestion.test.ts` and `test/searchModal.test.ts`.

[Session controls](../../../../../packages/legacy/web/app/components/composer/SessionControls.vue) and [side chat](../../../../../packages/legacy/web/app/components/sideChat/Pane.vue) supply the effort levels, current choice and recommendation to [UiLevelSlider](../../../../../packages/legacy/web/modules/ui/components/form/level-slider/LevelSlider.vue). Harness labels come from the composer utility. Agent choices retain their own names and order. Changes go back to the owning session or side chat controller.

[Model choices](../../../../../packages/legacy/web/app/lib/acp/modelChoices.ts) match a search by group, name or ID and partition matching rows by engine-qualified favorite key in one pass. The [picker](../../../../../packages/legacy/web/app/components/composer/Models.vue) reads the favorite marker from the section. Enter and pointer selection share the same availability rule, including offline favorites and restricted ACP models. Side chat requests the server-only scope. Exercise these paths in `test/acp.test.ts`.

## Context and commands

The composer warning, footer ring and Details meter use [resolveSessionContext](../../../../../packages/legacy/web/app/lib/session/context.ts). An unknown agent capacity remains zero for the footer and estimated for warnings. Details uses a loaded count even when zero. Both hosts mount the [context breakdown](../../../../../packages/legacy/web/app/components/context/Breakdown.vue). A session change that also changes turn state issues one read and retires the old reply.

[Menu options](../../../../../packages/legacy/web/app/lib/menu.ts) describe visible choices for slash commands and mentions. Command matching can use that contract without importing composer attachment logic. The [catalog](../../../../../packages/legacy/web/app/lib/session/catalog.ts) supplies the model contract for context limits, session controls and the RPC adapter.

## Fullscreen previews

[AnnotationToolbar](../../../../../packages/legacy/web/app/components/composer/AnnotationToolbar.vue) edits the selected tool, stroke, colour and size. [useAttachmentEditor](../../../../../packages/legacy/web/app/composables/composer/useAttachmentEditor.ts) owns the canvas, undo state, image loading and resize observer. Changing attachments or closing the stage invalidates the previous export. If a user undoes a shape, adds another annotation or starts a new stroke or text box during encoding, the editor drops the outdated result and stays open for another save. Only the composer releases the shared thumbnail URL.

The gallery and attachment editor share [UiModal](../../../../../packages/legacy/web/modules/ui/components/overlay/modal/Modal.vue). Its focus scope keeps Tab inside the preview and restores the opener after dismissal. Nested popovers can handle Escape first. Arrow navigation stays inside the gallery. The attachment editor handles undo, text cancellation and discard confirmation, then emits close after the leave transition. [Preview tests](../../../../../packages/legacy/web/test/imagePreview.test.ts) exercise these boundaries.

## Menu selection

A change to the mention token or its source retires the previous lookup and clears selectable results immediately. If the command list shrinks past the current index, selection returns to the first row. The [keyboard tests](../../../../../packages/legacy/web/test/composerSuggestion.test.ts) verify both transitions.

[useComposerSuggestions](../../../../../packages/legacy/web/app/composables/composer/useComposerSuggestions.ts) detects the trailing token, matches commands, loads mentions and owns selection and completion. Keyboard and pointer choices share the same insertion path. Box owns the textarea, mode changes, submission and native event handling.

During IME composition the textarea leaves key presses to the input method before checking shortcuts. Confirming or dismissing a candidate cannot apply a suggestion or send the draft.

## Annotating an attachment

[AttachmentPreview](../../../../../packages/legacy/web/app/components/composer/AttachmentPreview.vue) owns the modal, tool menu, dismissal and notifications. [useAttachmentEditor](../../../../../packages/legacy/web/app/composables/composer/useAttachmentEditor.ts) observes the stage and translates pointer positions to image pixels. Strokes, shapes and text share one commit path. Only committed shapes enter undo history and export. The preview and export share a painter. The encoded type determines the replacement filename. The composer owns file replacement and thumbnail URLs. [Editor tests](../../../../../packages/legacy/web/test/attachmentEditor.test.ts) cover this boundary.

[useComposerSubmission](../../../../../packages/legacy/web/app/composables/composer/useComposerSubmission.ts) snapshots the routed message or shell command and attachments. Retry consumes one failed operation, preserving later edits and allowing new queued messages while a previous one is in flight. File reads dispatch only through their original connection. Changing session or connection retires retry state. See [submission tests](../../../../../packages/legacy/web/test/nextPromptComposer.test.ts).

[useComposerField](../../../../../packages/legacy/web/app/composables/composer/useComposerField.ts) owns textarea focus, sizing and key handling for new and existing sessions. It reconnects the observer after drop, recording or offline UI replaces the field. Composing keys stay with the IME and partial prefixes do not change modes. Completion selection precedes submission. Enter, dictation, Send and Queue share the guard for content, file readiness and pending sends.
