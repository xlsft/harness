# Provider cards and estimates

![Provider cards and model choices. A primary credential change invalidates discovery and any check using the previous key.](architecture.svg)

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/models)

[Card](../../../../../../packages/legacy/web/app/components/settings/models/Card.vue) coordinates provider status, model selection and editor visibility. [Credentials](../../../../../../packages/legacy/web/app/components/settings/models/Credentials.vue) owns key editing. [Balance](../../../../../../packages/legacy/web/app/components/settings/models/Balance.vue) owns a separate draft and exposes availability, label, editing state, pending state and a toggle to the card.

## Estimate lifecycle

1. On mount the balance editor calls [limits.readProvider](../../../../../../packages/legacy/web/app/stores/limits.store.ts). Only a response with `balanceEntry` enables editing. An unavailable read leaves the action hidden.
2. Opening the form copies an estimate into a local draft. Zero remains a valid estimate. Without an estimate the input starts empty.
3. Save sends an amount and an optional timestamp through `saveEstimate`. An explicit date means local midnight converted to ISO. Omitting the date means now. Clear omits the amount and date.
4. A pending save blocks a second submission. Success replaces the limits snapshot and closes the form. Failure emits the error to the card and leaves the draft open for retry.
5. A provider or connection change replaces the keyed editor. Its predecessor cannot populate the replacement's draft.

Run `pnpm exec vitest run test/settings/providerBalance.test.ts test/settings/providerKeys.test.ts` from the UI package. Check permission loss, changing connections, saving zero, clearing and retrying after a failed save.

## Catalog after a provider change

[Providers](../../../../../../packages/legacy/web/app/components/settings/models/Providers.vue), [Local](../../../../../../packages/legacy/web/app/components/settings/models/Local.vue) and [Slots](../../../../../../packages/legacy/web/app/components/settings/models/Slots.vue) refresh the effective catalog through the [device store](../../../../../../packages/legacy/web/app/stores/device.store.ts). The device operation selects a catalog-only refresh. It never writes to another store's state.

[Session options](../../../../../../packages/legacy/web/app/lib/session/options.ts) owns the model list and accepts snapshots in the same order for startup, settings and focus events. Only a refresh that requests reconciliation may switch an unavailable model in a running session. See `test/modelCatalog.test.ts` for overlapping reads in both directions.

## Load a provider catalog

The [provider store](../../../../../../packages/legacy/web/app/stores/providers.store.ts) shares concurrent list reads. Each connection owns its preset lookup, including a valid empty catalog. A failed lookup is eligible for retry. A forced refresh bypasses a pre-mutation list read while retaining the preset lookup. [Images](../../../../../../packages/legacy/web/app/components/settings/models/Images.vue) uses the same catalog to resolve provider icons.

[useProviderCatalog](../../../../../../packages/legacy/web/app/composables/settings/useProviderCatalog.ts) owns the mounted section's loading state, visible errors and latest result. Search choices load in parallel. Classifier defaults need the accepted list's administration flag. Replacing the connection, requesting a newer list or leaving the section retires old results. Run `pnpm exec vitest run test/settings/providerCatalog.test.ts test/providerSettings.test.ts`.

## List and add providers

[Group](../../../../../../packages/legacy/web/app/components/settings/provider/Group.vue) indexes connections by preset in one pass. Providers without a current preset appear in Custom. The panel counts editable connections before offering another scope. It owns the active draft, create lock, refresh and newly created ID. [Models](../../../../../../packages/legacy/web/app/components/settings/models/Providers.vue) supplies the custom protocol editor and classifier row. [Search](../../../../../../packages/legacy/web/app/components/settings/search/Frame.vue) supplies the built-in status row. Both use [Connect](../../../../../../packages/legacy/web/app/components/settings/provider/Connect.vue) for presets. Run `pnpm exec vitest run test/settingsProvider.test.ts` for orphan ordering, scope restrictions, failure recovery and fresh cards.

[requiresGlobalScope](../../../../../../packages/legacy/web/app/lib/providers/types.ts) is the shared rule for the add button and the submitted draft. A classifier or local model preset requires global management. A local search preset may be personal.

## Connected provider actions

[Header](../../../../../../packages/legacy/web/app/components/settings/provider/Header.vue) renders status and actions around a slot for the card's own content. [useProviderCard](../../../../../../packages/legacy/web/app/composables/settings/useProviderCard.ts) runs Test, Enable and Disconnect. The four-second confirmation belongs to the selected provider. The model card coordinates the discovery and credential editors. The [search card](../../../../../../packages/legacy/web/app/components/settings/search/Card.vue) retains its own key, URL and query options. Verify actions with `pnpm exec vitest run test/settings/providerActions.test.ts`.

Model and search cards use [useProviderCard](../../../../../../packages/legacy/web/app/composables/settings/useProviderCard.ts) to notify their section once after a successful write. Saving connection details or the primary key closes the editor and clears its last test. The model card also invalidates discovery and reloads an open list. Additional credentials leave discovery intact. Failed writes keep the draft and display an error.

A provider test belongs to the primary credentials it started with. [Connection actions](../../../../../../packages/legacy/web/app/composables/connections/useConnectionActions.ts) track test requests separately from authorization. After a successful primary edit the card retires the previous check and permits a new test immediately. Late successes and failures cannot describe the new credentials. A failed edit keeps the current test valid.

## Model discovery and manual entries

[Discovery](../../../../../../packages/legacy/web/app/components/settings/models/Discovery.vue) stays mounted when the list closes. It preserves the search filter, manual ID and current offers. The filter applies only while the search field is visible. If replacing credentials returns ten or fewer models, every offer is visible. The card can toggle the list and invalidate it after a primary edit.

[useProviderModels](../../../../../../packages/legacy/web/app/composables/settings/useProviderModels.ts) runs the same discovery operation when opening the list and after a primary credential change. It indexes enabled catalog IDs by upstream model and compares saved entries with the full discovery response before filtering. The first 80 matching offers appear above the saved entries absent from discovery. Both use the same switch, which adds a model by upstream name or removes the first matching catalog ID. An offer outside the filter or display limit never reappears as a manual entry. Check this ordering and both switch directions in `test/settings/providerActions.test.ts`.

Reopening a provider joins its active discovery. Saving the primary key retires the previous list and refreshes an open card. Manual IDs and offered switches share a lock per upstream. Model and search cards track pending work by action so a header test cannot unlock level or pricing writes. Session defaults remain local. Supported levels and recommendations go through the provider store. See [provider model tests](../../../../../../packages/legacy/web/test/settings/providerModels.test.ts).

## Model defaults and effort levels

[Enabled](../../../../../../packages/legacy/web/app/components/settings/models/Enabled.vue) uses [useEnabledModels](../../../../../../packages/legacy/web/app/composables/settings/useEnabledModels.ts) to match each enabled model to its session catalog entry. [CheckSwitch](../../../../../../packages/legacy/web/app/components/settings/CheckSwitch.vue) chooses the default model. A stored ACP model belongs to its agent, so choosing a server model with the same ID still saves that server model. [Efforts](../../../../../../packages/legacy/web/app/components/settings/models/Efforts.vue) renders the same compact choices for three distinct operations.

| Control | Where the value comes from | What a click changes |
| --- | --- | --- |
| Default effort | Session catalog and [browser defaults](../../../../../../packages/legacy/web/app/composables/session/useSessionDefaults.ts) | Sets this browser’s preferred effort for the model. |
| Takes | Provider’s supported levels | Sends the updated levels in canonical order. The request omits the recommendation. |
| Recommended | Provider’s current recommendation | Sends the existing levels and the selected recommendation. Choosing none sends an explicit empty recommendation. |

Both provider edits share the pending state for that model and request a catalog refresh on success. The [action tests](../../../../../../packages/legacy/web/test/settings/providerActions.test.ts) check the browser and server calls separately.

## Model token prices

[useModelPricing](../../../../../../packages/legacy/web/app/composables/settings/useModelPricing.ts) owns one draft per provider card. Its field list drives initial values, inputs and the all-blank check. An empty draft explicitly sets no price. Otherwise both input and output are required. Zero is a value, and blank cache rates remain unspecified. Saving a manual price and accepting a held proposal share the card's pending and error state. Acceptance uses the provider's proposal and discards an open draft for that model. A refused save keeps the draft for retry. Run `pnpm exec vitest run test/settings/providerPricing.test.ts`.

A completed price change refreshes the list and closes only the editor instance associated with that request. Switching models or reopening an editor while a save is pending preserves the new draft.

Opening discovery hides the price and effort editors while preserving their drafts. Removing a model retires both editors for that model. Losing edit access hides both editors and keeps browser defaults available.

## Default models

[slotModelOptions](../../../../../../packages/legacy/web/app/lib/providers/types.ts) selects global language models for defaults, the advisor and the classifier. The classifier keeps provider groups and omits context window hints.

[Slots](../../../../../../packages/legacy/web/app/components/settings/models/Slots.vue) loads the selected models, server defaults and edit access together. An edit replaces one role in a copy of the full selection, preserving the hidden plan role. The submission lock spans the write and model catalog refresh. A failure restores the prior selection and releases the lock for retry. [Slot tests](../../../../../../packages/legacy/web/test/settings/modelSlots.test.ts) cover duplicate events, failed writes and read-only access.

## Model tuning

[Tuning](../../../../../../packages/legacy/web/app/components/settings/models/Tuning.vue) renders speed, cache and advisor from one field list. The [preference coordinator](../../../../../../packages/legacy/web/app/composables/settings/usePreferenceFields.ts) owns the complete modelTuning update, lock and rollback.

A failed initial preference read keeps the section title and error visible. Try again reads the active connection’s preferences through the same coordinator. Controls appear only after a successful read. A rejected update restores the previous values and leaves the controls available for editing. The [tuning tests](../../../../../../packages/legacy/web/test/settings/session.test.ts) verify both paths and that retrying a read sends no update.

Classifier and search settings retire pending reads when a newer read or optimistic edit starts. An older response cannot restore a previous access level, replace the new choice or display an outdated error. Independent writes retain their existing rollback rules. See [provider settings tests](../../../../../../packages/legacy/web/test/providerSettings.test.ts).

## ACP agent registry

The [ACP store](../../../../../../packages/legacy/web/app/stores/acp.store.ts) resolves AgentService on the active transport. It reads install events directly and update events through their progress field, preserving the original messages until the client reports a completed agent. Authentication uses the generated request and response. Session options apply the generated registry result and own mode rollback.

[useAcpRegistry](../../../../../../packages/legacy/web/app/composables/settings/useAcpRegistry.ts) owns catalog loading, filtering, per-agent locks, install progress and login instructions. Reconnection clears pending UI and retires prior responses. [Acp](../../../../../../packages/legacy/web/app/components/settings/models/Acp.vue) renders the catalog through UiDisclosureRow and UiInput. [Session options](../../../../../../packages/legacy/web/app/lib/session/options.ts) owns model probe polling and accepts current agent updates. See the [registry tests](../../../../../../packages/legacy/web/test/settings/acpRegistry.test.ts).

[ACP](../../../../../../packages/legacy/web/app/components/settings/models/Acp.vue) sends load and mutation failures to one inline notice. Installation, update, removal and authentication publish returned agents to the session registry, which owns model probes. A successful registry reload clears the notice. A failed update releases progress for retry without fetching the entire registry.

## Image model access

[Images](../../../../../../packages/legacy/web/app/components/settings/models/Images.vue) mounts [ImageAdd](../../../../../../packages/legacy/web/app/components/settings/models/ImageAdd.vue) for the selected provider. The form owns its draft and builds the creation request. Choosing a different provider starts an empty draft. An empty price omits pricing, while a typed zero sets a rate of zero.

[ImageRoles](../../../../../../packages/legacy/web/app/components/settings/models/ImageRoles.vue) emits a new role list for each toggle. An empty list allows everyone. ImageAdd stages the selection until submission. [ImageRow](../../../../../../packages/legacy/web/app/components/settings/models/ImageRow.vue) sends role and enablement changes immediately and renders the acknowledged result. Only administrators can edit access to a shared model. Personal models omit the role picker and creation sends no roles. See [model form tests](../../../../../../packages/legacy/web/test/settings/modelForms.test.ts).

[useImageModelEditors](../../../../../../packages/legacy/web/app/composables/settings/useImageModelEditors.ts) groups models by provider, keeps orphan rows visible and derives both descriptions and example IDs from the provider API. One price editor serves the whole catalog. Its fields drive initial values, inputs and submission. Saving sends all three rates with empty fields converted to zero. A skipped or failed write preserves the draft. A successful save closes only the submitted draft. Edits typed while the request runs remain available for another save. A catalog refresh retires the editor if its model disappears or loses edit access. Confirmed changes to a row or the server default produce a new local snapshot and leave the original settings response intact. Creating a model reloads the catalog.

[useImageSettings](../../../../../../packages/legacy/web/app/composables/settings/useImageSettings.ts) derives eligible account, server and device choices and shares the catalog submission lock. Removing a server model refreshes only the catalog and personal choice. Clear preserves input typed during a pending request. Server-only screens skip device and account lookups. The [image tests](../../../../../../packages/legacy/web/test/settings/imageModels.test.ts) cover concurrent writes, switching providers, orphan rows and device drafts.

## Local and image operations

[Images](../../../../../../packages/legacy/web/app/components/settings/models/Images.vue) and [speech provider settings](../../../../../../packages/legacy/web/app/components/settings/speech/Kind.vue) use [useFormSubmission](../../../../../../packages/legacy/web/app/composables/forms/useFormSubmission.ts) to prevent duplicate mutations. An image removal and its reload share a single lock. Download progress remains independent of key and endpoint forms. Exercise repeated activation in `test/settings/modelForms.test.ts`.

[AddRow](../../../../../../packages/legacy/web/app/components/settings/AddRow.vue) shows the custom editor for [local endpoints](../../../../../../packages/legacy/web/app/components/settings/models/Local.vue) and [provider groups](../../../../../../packages/legacy/web/app/components/settings/provider/Group.vue). The group supplies the action label only when the user can add a provider. Existing custom providers stay visible when the editor opens.

Local and Custom use UiField for endpoint inputs and SettingsProviderForm for cancellation, readiness and pending submissions. Local keeps credentials on the device and refreshes after a successful add. Custom validates extra headers and emits provider drafts or patches.

[useLocalModels](../../../../../../packages/legacy/web/app/composables/settings/useLocalModels.ts) owns device probes, the endpoint draft and Ollama progress. Mutations use one notice and hold the affected provider lock through refresh. Only the latest probe updates rows. A failed pull can retry with the same name. Closing cancels the pull and late completion cannot launch another probe.

[useAcpRegistry](../../../../../../packages/legacy/web/app/composables/settings/useAcpRegistry.ts) resolves installed and available agents into rows with separate pending states, progress and sign-in instructions. Verifying or uninstalling one agent leaves the others intact. Reconnecting clears all three collections.

[Enabled](../../../../../../packages/legacy/web/app/components/settings/models/Enabled.vue) retains edits while discovery hides the list. Removing a model retires its price and effort editors. Reintroducing the same ID starts from the new catalog values.

## Image model edits

[Images](../../../../../../packages/legacy/web/app/components/settings/models/Images.vue) owns the draft. The [image store](../../../../../../packages/legacy/web/app/stores/images.store.ts) resolves the generated ImageService on the active connection for each operation. [Editor types](../../../../../../packages/legacy/web/app/lib/images/types.ts) derive the shared fields from the generated messages.

Omitting pricing keeps the current price. A null draft sets `clearPricing`. A zero price sends a present pricing message. An empty role selection sends a present list with no entries. The [store test](../../../../../../packages/legacy/web/test/images.store.test.ts) checks these distinctions after Connect serialization.

## Provider actions

The [provider store](../../../../../../packages/legacy/web/app/stores/providers.store.ts) resolves generated ProviderService operations on the active connection for each test, deletion, model removal and price change. The card passes its cancellation signal when checking a key. The price editor sends an absent pricing message to clear a price and a present message for explicit zero rates. [Catalog tests](../../../../../../packages/legacy/web/test/settings/providerCatalog.test.ts) verify both operations across a server switch.
