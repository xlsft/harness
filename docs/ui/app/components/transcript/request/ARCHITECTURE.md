# Local device decisions

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/transcript/request)

![Device prompts share the same controls and submit lock while each caller owns its payload.](architecture.svg)

[Device](../../../../../../packages/ui/app/components/transcript/request/Device.vue) owns the pending card, remote restriction, local errors and resolved summary. [Computer](../../../../../../packages/ui/app/components/transcript/request/Computer.vue) owns the selected application IDs. [Skill](../../../../../../packages/ui/app/components/transcript/request/Skill.vue) edits its own draft and scope. Both call the [device store](../../../../../../packages/ui/app/stores/device.store.ts). [useFormSubmission](../../../../../../packages/ui/app/composables/forms/useFormSubmission.ts) blocks a second decision while either action is pending. A rejected request leaves the card available for retry. A transcript event resolves the card.

Run `pnpm exec vitest run test/transcriptDevice.test.ts test/computerUse.test.ts test/demoRecording.test.ts`.

## Alternate replies

[Site](../../../../../../packages/ui/app/components/transcript/request/Site.vue) checks the active connection before granting or denying browser access. [Question](../../../../../../packages/ui/app/components/transcript/request/Question.vue) collects answers and handles skipping or using a queued message. Each card gives all its choices one submission lock. A failure uses [errorText](../../../../../../packages/ui/app/lib/error.ts) to remove the RPC prefix and leaves the current draft in place. Test simultaneous choices in `test/transcriptReplies.test.ts`.

## External commands

Computer access cards show the settings command only on desktop when the permission includes a settings URL. See [external destinations](../../app/ARCHITECTURE.md#external-destinations) for the host behavior.
