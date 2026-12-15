# Settings

![Page.vue coordinates Access check, Managed policy, Directory lifetime. The directory belongs to one server. Other mounted settings forms can keep their drafts.](architecture.svg)

[Page](Page.vue) resolves the selected section against the caller's access. When the connection version changes, it clears the managed policy and reloads access. Only the [user directory](users/ARCHITECTURE.md) is keyed by that version. Remounting the whole page would also discard unrelated form drafts.

## Adding a setting

1. Decide whether the value follows the account, device or browser. For server values, read and update through the owning domain store. For browser preferences, see [view choices](../../composables/settings/useViewChoice.ts) and [pinned keys](../../composables/settings/usePinnedKeys.ts).
2. Initialize a local draft from a snapshot. Clone nested fields that the user can edit. Preserve the difference between an absent field and an explicit empty value when building the request.
3. Compose existing [settings layouts](../../../modules/ui/components/layout) with shared inputs. Use [useFormSubmission](../../composables/forms/useFormSubmission.ts) to guard concurrent submissions and expose errors. Keep independent operations such as testing and saving separate.
4. Exercise read-only access, failed submission, retry and switching servers while data is pending.

[Provider connections](connections/ARCHITECTURE.md) show how two features share an editor. [Imports](import/ARCHITECTURE.md) show how a preview can expire before submission.

Run `pnpm exec vitest run test/settings` from the UI package.
