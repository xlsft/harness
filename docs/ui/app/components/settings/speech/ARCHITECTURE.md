# Dictation and read aloud

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/speech)

![Speech choices and local models. A new catalog supersedes older reads while provider and model locks stay independent.](architecture.svg)

[Frame](../../../../../../packages/legacy/web/app/components/settings/speech/Frame.vue) loads providers, settings and local models together. [Kind](../../../../../../packages/legacy/web/app/components/settings/speech/Kind.vue) derives the effective provider for dictation or narration. It constructs a patch for the selected scope and delegates persistence to the frame.

A provider's bundled voices are available before discovery completes. Each provider or model change invalidates the previous lookup. An offline service leaves the bundled choices intact. Local voices appear when installed or already selected. [Speech form tests](../../../../../../packages/legacy/web/test/settings/modelForms.test.ts) exercise edits, provider switches, automatic reading and late discovery.

## Audio ownership

[useDictation](../../../../../../packages/legacy/web/app/composables/speech/useDictation.ts) owns the microphone for the mounted composer. Closing the composer during provider lookup prevents a permission request. If permission arrives after closing, the recorder stops every track before allocating an audio context. A final recording chunk delivered after closing cannot start transcription. [Dictation tests](../../../../../../packages/legacy/web/test/dictation.test.ts) exercise these timings with simulated media devices.

[Read aloud](../../../../../../packages/legacy/web/app/composables/speech/useReadAloud.ts) uses one application-wide [speech player](../../../../../../packages/legacy/web/app/lib/speech/player.ts) for provider audio. The player owns the synthesis handle until audio arrives and then owns the playback URL. Stop cancels pending work or pauses the current element and releases its URL. Completion, errors and play rejection release the same resource once. Each play has its own identity so a delayed callback cannot end a replay of the same turn. See [read aloud tests](../../../../../../packages/legacy/web/test/readAloud.test.ts).

[Speech settings](../../../../../../packages/legacy/web/app/components/settings/speech/Kind.vue) creates its own player for provider previews. Stopping a preview or closing the form cancels the request and discards late audio before allocating a URL. An active preview releases its URL on either action. Transcript playback remains independent. Browser voice previews still use Read aloud and its Web Speech controls. The [preview tests](../../../../../../packages/legacy/web/test/settings/modelForms.test.ts) cover both stages, end and error events, and rejected playback.

All six speech choices use the wide UiSettingsSelect layout. Its actions slot keeps preview available if the provider supports playback without a speed control. The form converts only the speed value to a number and writes it to the active scope.

## Provider mutations

[useSpeechProviders](../../../../../../packages/legacy/web/app/composables/settings/useSpeechProviders.ts) groups models by provider and tracks progress per model. The management rows and selectors share one grouping of local and global providers. A key editor uses the same permission check for display and submission. Each row exposes its own pending state. A download reported by the catalog starts at zero percent until live progress arrives. Each section locks mutations per provider key or local model. Independent changes can finish concurrently. Each successful change requests a catalog refresh. SettingsProviderForm and UiField keep failed key drafts editable. Losing permission clears the draft. Closing the section suppresses notifications while downloads continue.

Only the most recent catalog request can publish provider and model rows or a failure. A settings edit acknowledged while the catalog loads retains its new value. [Catalog tests](../../../../../../packages/legacy/web/test/settings/speechCatalog.test.ts) complete overlapping refreshes out of order and change dictation language during a refresh.

[useSpeechChoices](../../../../../../packages/legacy/web/app/composables/settings/useSpeechChoices.ts) builds device and synced controls, emits complete typed patches and owns preview playback. Each scope keeps its selected provider visible even if it becomes unavailable. Selecting a provider resets the model and any voice for that scope while keeping dictation language or narration speed. Model, language, voice and speed edits target the device override when present and the synced choice otherwise. Local models and voices share one visibility rule. Voice discovery follows the provider and model, so speed and voice edits reuse the pending lookup. useSpeechProviders supplies provider status, key permissions and model actions. Kind renders the controls.

## Provider credentials and model removal

The [speech store](../../../../../../packages/legacy/web/app/stores/speech.store.ts) binds key changes to SpeechService and model deletion to AgentService on the active connection. The key editor uses SetProviderKeyRequest and sends a trimmed key. A successful mutation requests a new catalog. Download and synthesis adapters retain responsibility for progress, audio assembly and cancellation.
