# Dictation and read aloud

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/speech)

![Device overrides take priority. Provider changes reset model and voice in the chosen scope.](architecture.svg)

[Frame](../../../../../../packages/ui/app/components/settings/speech/Frame.vue) loads providers, settings and local models together. [Kind](../../../../../../packages/ui/app/components/settings/speech/Kind.vue) derives the effective provider for dictation or narration. It constructs a patch for the selected scope and delegates persistence to the frame.

A provider's bundled voices are available before discovery completes. Each provider or model change invalidates the previous lookup. An offline service leaves the bundled choices intact. Local voices appear when installed or already selected. [Speech form tests](../../../../../../packages/ui/test/settings/modelForms.test.ts) exercise edits, provider switches, automatic reading and late discovery.

## Audio ownership

[Read aloud](../../../../../../packages/ui/app/composables/speech/useReadAloud.ts) uses one application-wide [speech player](../../../../../../packages/ui/app/lib/speech/player.ts) for provider audio. The player owns the synthesis handle until audio arrives and then owns the playback URL. Stop cancels pending work or pauses the current element and releases its URL. Completion, errors and play rejection release the same resource once. Each play has its own identity so a delayed callback cannot end a replay of the same turn. See [read aloud tests](../../../../../../packages/ui/test/readAloud.test.ts).
