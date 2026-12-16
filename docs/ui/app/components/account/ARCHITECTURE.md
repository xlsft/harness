# Account switching

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/account)

![useAccountSwitcher coordinates recent accounts, signInServer and desktop logout. Managed configuration takes priority over the server selected in the menu.](architecture.svg)

[Menu](../../../../../packages/legacy/web/app/components/account/Menu.vue) owns the server input and two-step confirmation. It shares [useAccountSession](../../../../../packages/legacy/web/app/composables/account/useAccountSession.ts) with [Profile](../../../../../packages/legacy/web/app/components/settings/account/Profile.vue) for the current host label and desktop sign-out. Both reload the window only after logout succeeds.

## Switching servers

The menu binds `useAccountSwitcher` to its open state. On desktop it remembers the signed-in identity and reads the machine policy each time the menu opens. A response from an earlier opening cannot override the latest policy. The web menu can open the current server without loading device history.

A switch records the normalized destination and a one-time login request before invoking the shared logout action. A second submission cannot replace the destination while logout is pending. A failed switch leaves the form open for retry. See the [pending decision](../../../inactive-actions.md) about the saved target after failure.

 [Recent accounts](../../../../../packages/legacy/web/app/lib/account/recent.ts) owns the browser keys, URL fallback and recent identity list. Entries include the server, name and email. Keep credentials in the platform authentication flow.

[Desktop sign-in](../../../../../packages/legacy/web/app/components/desktop/SignIn.vue) consumes the request after resolving machine configuration. A managed server has priority. Storage failure leaves the manual sign-in path available.

Run `pnpm exec vitest run test/account.session.test.ts test/account.recent.test.ts test/desktopSignIn.test.ts` from the UI package. Include unavailable storage, bare host names and a second visit after the request was consumed.

## Profile and device requests

The [account store](../../../../../packages/legacy/web/app/stores/account.store.ts) resolves the generated DeviceAuthService on the active session client for each operation. The store retains the original [User and Device messages](../../../../../packages/legacy/web/app/gen/harness/auth/v1/auth_pb.ts). A missing user stays absent. The menu and profile read the role enum directly. The profile chooses labels by sign-in source. The [avatar helper](../../../../../packages/legacy/web/app/lib/account/avatar.ts) resolves a URL using the object hash and leaves the 64-bit size intact. The editor uses the protobuf initializer for UpdateMeRequest. Updating a name leaves the avatar untouched. Sending an empty image clears it. The [account fixture](../../../../../packages/legacy/web/test/fixtures/settings/account.ts) registers these RPCs with the test router so store tests exercise request presence and password revocation through the same service.

## Password changes

[Profile](../../../../../packages/legacy/web/app/components/settings/account/Profile.vue) mounts [Password](../../../../../packages/legacy/web/app/components/settings/account/Password.vue) for a local account and keys it by user ID. The form owns its three fields, revocation choice, validation and submission lock. A refusal leaves the draft for correction. Success clears the draft and requests a device refresh from Profile. Leaving the form suppresses late notifications. Run `pnpm exec vitest run test/settings/accountPassword.test.ts`.

## Usage breakdowns

[Usage](../../../../../packages/legacy/web/app/components/settings/account/Usage.vue) renders the filter controls. [createUsageSeries](../../../../../packages/legacy/web/app/lib/usage/series.ts) assigns five distinct chart colours. Visible models keep their slots across ranking changes. Returning models reclaim only unused slots. Further models share the dimmed Other series. [Palette tests](../../../../../packages/legacy/web/test/usageSeries.test.ts) merge disjoint ranges and change ranks. Its model and user breakdowns share [UsageTable](../../../../../packages/legacy/web/app/components/settings/account/UsageTable.vue). Each instance receives one nonempty collection. Model rows look up their chart colour and show pricing hints. User rows add last activity and emit the selected user ID back to the report. The table never fetches a report or resolves export permissions.

[useUsageChart](../../../../../packages/legacy/web/app/composables/account/useUsageChart.ts) groups each bucket with the same palette the table uses for model colours. Switching to a report without priced tokens resets the metric to tokens. The chart and both tables use [shared formatters](../../../../../packages/legacy/web/app/lib/usage/format.ts). A plus sign means part of the total has no price. An unpriced model shows tokens only. Run `pnpm exec vitest run test/settings/usageChart.test.ts test/settings/usageTable.test.ts test/usage.test.ts`.

Changing the report range or scope supersedes earlier report reads. Only the latest read can publish totals, rows, an error or completion. The [ordering test](../../../../../packages/legacy/web/test/settings/usageReport.test.ts) resolves and rejects older reads after the current report has rendered.

[useUsageReport](../../../../../packages/legacy/web/app/composables/settings/useUsageReport.ts) waits for access and shares outstanding reads by scope and range across filters and the directory. Settled reads leave the map so subsequent visits fetch fresh data. The picker never repeats a failed 90-day Everyone request during that refresh. CSV uses its own submission lock and error notice. Report updates preserve export feedback, and a truncated download raises a warning. The settings page keys the report by connection version. A narrower range can replace the picker directory even when empty. Report, export and picker use the same range calculation.

## Authenticator codes

[Mfa](../../../../../packages/legacy/web/app/components/settings/account/Mfa.vue) shows a single code form. Enrollment displays the QR code and requests a numeric keyboard. Disabling also accepts recovery codes. The form trims the code on submit, locks the selected action and field through the status refresh, and keeps a rejected code editable. The [form tests](../../../../../packages/legacy/web/test/settings/accountMfa.test.ts) cover each operation, repeated submissions and reconnects.

[useAccountMfa](../../../../../packages/legacy/web/app/composables/account/useAccountMfa.ts) owns one active operation and a submission lock per connection. A server change retires status, QR secrets, recovery codes and pending requests before reading the next account. An old response cannot refresh or lock the new form. Recovery codes appear before the status refresh so they survive its failure.

## Profile freshness

[useAccountConnection](../../../../../packages/legacy/web/app/composables/account/useAccountConnection.ts) starts profile, device and authenticator reads independently. It retires each panel’s pending actions before the next server loads or when the panel closes.

The menu watches the [connection version](../../../../../packages/legacy/web/app/stores/connection.store.ts). Switching directly between servers can keep the connected flag true. A version change requests the new profile without remounting settings or clearing an unfinished display name. The [account store](../../../../../packages/legacy/web/app/stores/account.store.ts) watches the same version as the profile panel. This clears the previous snapshot before the panel starts its next read, even if the connection store was created first. Starting an edit also invalidates outstanding reads.

The menu accepts a cached profile. Opening settings bypasses a completed snapshot but joins a pending request. Only an explicit force replaces that request. The [mount tests](../../../../../packages/legacy/web/test/settings/accountProfile.test.ts) cover initial sharing, reopening settings and switching servers with an old request still in flight. The [store tests](../../../../../packages/legacy/web/test/account.store.test.ts) cover forced reads and edits.

Profile reads and edits use separate counters. Reopening settings during a write can start a second read against the previous profile. A successful update retires that read, even if it finishes after the edit. A replacement edit or a connection change still invalidates the older write. [Profile tests](../../../../../packages/legacy/web/test/account.store.test.ts) cover both completion orders.

[useAccountProfile](../../../../../packages/legacy/web/app/composables/account/useAccountProfile.ts) owns the display name draft and one write lock per connection. Name and avatar updates return full profiles and cannot overlap. Late replies preserve further edits. Closing the panel or changing servers retires unfinished avatar preparation. [useAccountDevices](../../../../../packages/legacy/web/app/composables/account/useAccountDevices.ts) reloads per connection and after password changes. Sign-out requires a second activation and locks one device. A late device list cannot resurrect a revoked row. See [profile integration tests](../../../../../packages/legacy/web/test/settings/accountProfile.test.ts).

[Account timestamps](../../../../../packages/legacy/web/app/lib/account/time.ts) use the browser locale in Profile and en-US in directory rows. Profiles show “just now” under 90 seconds and a date after 30 days. Usage keeps rounded elapsed units. Directory accounts and devices use compact ages. [Time tests](../../../../../packages/legacy/web/test/account.time.test.ts) cover the boundaries.
