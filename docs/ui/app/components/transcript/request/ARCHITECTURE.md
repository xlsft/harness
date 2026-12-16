# Local device decisions

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/transcript/request)

![Local device decisions. Replaying the same request preserves its draft. Switching requests clears it.](architecture.svg)

[Device](../../../../../../packages/legacy/web/app/components/transcript/request/Device.vue) renders decisions, messages and summaries. [useDeviceRequest](../../../../../../packages/legacy/web/app/composables/transcript/useDeviceRequest.ts) binds locality, retries and a [submission lock](../../../../../../packages/legacy/web/app/composables/forms/useFormSubmission.ts) to a session and request ID. Replay preserves the draft. Replacement drops the previous lock, draft and late errors. The [computer card](../../../../../../packages/legacy/web/app/components/transcript/request/Computer.vue) uses useComputerAccess for desktop availability and app selection. The [skill card](../../../../../../packages/legacy/web/app/components/transcript/request/Skill.vue) uses useSkillReview for content, destination and notes. Both submit through the [device store](../../../../../../packages/legacy/web/app/stores/device.store.ts). A transcript event resolves the card.

Run `pnpm exec vitest run test/transcriptDevice.test.ts test/computerUse.test.ts test/demoRecording.test.ts`.

## Alternate replies

[Site](../../../../../../packages/legacy/web/app/components/transcript/request/Site.vue) checks the active connection before granting or denying browser access. [Question](../../../../../../packages/legacy/web/app/components/transcript/request/Question.vue) collects answers and handles skipping or using a queued message. Each card gives all its choices one submission lock. A failure uses [errorText](../../../../../../packages/legacy/web/app/lib/error.ts) to remove the RPC prefix and leaves the current draft in place. Test simultaneous choices in `test/transcriptReplies.test.ts`.

## External commands

Computer access cards show the settings command only on desktop when the permission includes a settings URL. See [external destinations](../../app/ARCHITECTURE.md#external-destinations) for the host behavior.
