# Extension details

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/extensions)

![Extension catalog and actions. Catalog changes retire stale reads. The active selection controls navigation after a write.](architecture.svg)

[Detail](../../../../../packages/legacy/web/app/components/extensions/Detail.vue) displays the selected catalog item and coordinates action feedback. [useExtensionDetail](../../../../../packages/legacy/web/app/composables/extensions/useExtensionDetail.ts) owns the inspection, loading state and errors. Its identity includes the item, working directory and connection version. Any of these can invalidate the previous request.

| Selection | Source |
| --- | --- |
| Local skill with a command | Read the skill by name, path and working folder |
| Discovery listing | Resolve preview contents and load external details when an external ID exists |
| Ready connector | Inspect its server in the working folder |

Add a new read through the [extensions store](../../../../../packages/legacy/web/app/stores/extensions.store.ts). Apply the watcher's active check to success, failure and cleanup so a previous selection cannot clear a newer loading indicator. Derive display metadata in [useExtensionFacts](../../../../../packages/legacy/web/app/composables/extensions/useExtensionFacts.ts).

Run `pnpm exec vitest run test/extensions.detail.test.ts test/extensions.store.test.ts` from the UI package.

## Skill selection

[YoursSkills](../../../../../packages/legacy/web/app/components/extensions/YoursSkills.vue) and the sheet use [useSkillActions](../../../../../packages/legacy/web/app/composables/extensions/useSkillActions.ts) for toggles and removal. The menu reads the catalog switch. The sheet uses its latest confirmed switch even while the catalog refreshes. External installation submits the inspected hash and constructs the next selection using the generated skill schema. Approval is a separate operation that uses the installed content hash. Revocation sends an empty hash.

The sheet copies the command switch and external approval flags into its inspection state. Each action captures that state before awaiting the store. Success updates the captured flag and requests a catalog refresh. A rejected action leaves the selection unchanged. Switching skills while approval is pending keeps the incoming skill's flags and notices independent. The runner locks the sheet during a write. A successful write still refreshes the catalog after the user moves on. Only the originating selection may navigate to the installed row, show completion feedback, close after removal or start a plugin refresh. The runner checks the inspection object by identity, so reopening the same name on another device cannot accept a pending result.

The original catalog row stays untouched and toggling a flag does not refetch the skill files. See [detail tests](../../../../../packages/legacy/web/test/extensions.detail.test.ts).

## Commands shared by two views

[YoursPlugins](../../../../../packages/legacy/web/app/components/extensions/YoursPlugins.vue) and [Detail](../../../../../packages/legacy/web/app/components/extensions/Detail.vue) bind [usePluginActions](../../../../../packages/legacy/web/app/composables/extensions/usePluginActions.ts) to their working directory and action runner. The runner owns pending state, feedback and catalog invalidation. Approval sends the selected content hash. Revocation clears it.

After a change in the sheet the action refreshes the plugin pane, reads the list again and selects the matching ID if it still exists. Removal closes the sheet through the supplied callback. A catalog action needs no sheet instance. Exercise both callers in `test/extensions.detail.test.ts`.

[useExtensionRemoval](../../../../../packages/legacy/web/app/composables/extensions/useExtensionRemoval.ts) shares confirmation and removal between the catalog menus and the detail sheet. A local skill uses its command name, path and working folder. A stored external skill takes precedence over its command and uses its installed name. Plugins use their ID and marketplaces use their name. Cancellation skips the action runner. Only successful removal closes the sheet. The caller owns catalog refresh and error reporting.

## Project and installation folders

[Folder actions](../../../../../packages/legacy/web/app/composables/extensions/useExtensionFolder.ts) separate two paths. Selecting a project changes the catalog's working directory and triggers its existing reload watcher. The [shared picker](../../../../../packages/legacy/web/app/composables/platform/useFolderPicker.ts) keeps the current path on desktop cancellation and retires an open dialog when the project changes manually. Other hosts open the manual entry form. Revealing an installation uses the row's own folder and leaves the project untouched. The skill and plugin menus and the skill detail sheet share the same command, available only on desktop with a known path. Test both host branches in `test/extensions.folders.test.ts`.

## MCP operations

The [extensions store](../../../../../packages/legacy/web/app/stores/extensions.store.ts) resolves the current AgentService for server inspection, edits, approval, folder trust and tool rules. Creation and approval require a returned server entry. Edits submit the original version and surface conflicts. OAuth uses McpService on the same connection. The [enterprise store](../../../../../packages/legacy/web/app/stores/enterprise.store.ts) reads the MCP audit log with a default page size of 50. [Composer commands](../../../../../packages/legacy/web/app/lib/session/commands.ts) read AgentService prompts and resource mentions independently. A failed lookup returns an empty list.

[Connector fixtures](../../../../../packages/legacy/web/test/fixtures/extensions/mcp.ts) register individual RPCs on both services. They share a registry with the extension catalog, so a completed sign-in changes the server visible to AgentService. Run `pnpm exec vitest run test/extensions.store.test.ts test/session.commands.test.ts test/mcp.test.ts` to check these boundaries.

## Connector sign-in

[McpServer](../../../../../packages/legacy/web/app/components/extensions/McpServer.vue) delegates sign-in to [useConnectorSignIn](../../../../../packages/legacy/web/app/composables/extensions/useConnectorSignIn.ts). The extensions store starts a flow using the server ID. The platform opens the returned URL and the composable checks the flow ID every two seconds until it completes or fails.

The [shared action scope](../../../../../packages/legacy/web/app/composables/connections/useConnectionActions.ts) cancels waits when the connector ID or connection version changes, or when the sheet closes. Stale responses cannot launch a browser, publish errors or refresh a different server. Cancellation is local. It does not revoke authorization on the server. See `test/extensions.signIn.test.ts`.

## Embedded plugin panels

[Plugin pane](../../../../../packages/legacy/web/app/components/plugin/Pane.vue) renders the sandbox and host permission controls. [usePluginFrame](../../../../../packages/legacy/web/app/composables/extensions/usePluginFrame.ts) owns the message listener, source and nonce checks, subscriptions and document load. [usePluginPrompts](../../../../../packages/legacy/web/app/composables/extensions/usePluginPrompts.ts) queues capabilities in request order. Calls waiting for the same capability share one decision bound to the displayed content hash. A refusal lasts until the document retires. A network grant reloads the page. File results use [useOpenFile](../../../../../packages/legacy/web/app/composables/files/useFileCommands.ts). See the [frame tests](../../../../../packages/legacy/web/test/pluginFrame.test.ts).

Reloading a document, stopping navigation or closing the panel retires its pending requests before settling queued prompts. Each frame restarts its request IDs, so the host checks the document revision again after asynchronous work. A late response can neither replace the displayed page nor send a result or session event into the next frame. A pending grant belongs to the original prompt even when a replacement asks for the same capability.

[PageRowMenu](../../../../../packages/legacy/web/app/components/page/RowMenu.vue) and [file actions](../../../../../packages/legacy/web/app/composables/files/useFileActions.ts) use [the same command runner](../../../../../packages/legacy/web/app/composables/navigation/useRowMenuAction.ts). It rejects commands missing from the current menu and disabled items, closes before dispatch and reports one error without transport prefixes. Extension rows and connectors inherit the default menu trigger. Session details retain named row triggers. File positioning and separator policy remain local.

## Installation from discovery

The catalog and detail panel call `installListing` on the [extensions store](../../../../../packages/legacy/web/app/stores/extensions.store.ts) with the selected project. The store combines the plugin returned by installation with publisher, licensing and category data from the listing. The approval sheet receives that result directly. Approval remains a separate action. The source form, catalog and plugin menu use [resolveInstallNotice](../../../../../packages/legacy/web/app/lib/extensions/view.ts) for installation feedback.

## Discovery pagination

The [extensions store](../../../../../packages/legacy/web/app/stores/extensions.store.ts) accepts the latest catalog response. Starting another load invalidates the previous cursors immediately, even while the old cards are still on screen. Clearing the store also removes the visible cards.

[Discovery](../../../../../packages/legacy/web/app/lib/extensions/discovery.ts) pairs the accepted response with its folder and filters. A page request consumes the cursor of a specific section. Readers of that section share a pending request and its failure. A retry starts a fresh read. Other sections can finish independently. The first page's explicit refresh flag does not carry over. Only the original query and section can accept an append. [Catalog tests](../../../../../packages/legacy/web/test/extensions.store.test.ts) exercise concurrent readers, retry and identical cursor strings across folders.

[Discover](../../../../../packages/legacy/web/app/components/extensions/Discover.vue) keeps loading and retry labels local to the displayed response. Replacing the response releases the previous button lock immediately. A late rejection updates only the detached state. The [view regression test](../../../../../packages/legacy/web/test/extensions.discovery.test.ts) replaces the catalog while keeping the same section key and cursor.

## Catalog filters

[useExtensionFilters](../../../../../packages/legacy/web/app/composables/extensions/useExtensionFilters.ts) builds toolbar options and clears the previous selection on tab and view changes. Installed rows are filtered locally after merging pending skills into the external group. Discover receives a typed query for remote filtering.

[useExtensionCatalog](../../../../../packages/legacy/web/app/composables/extensions/useExtensionCatalog.ts) batches folder, tab and filter changes. Discover waits 250 ms for typing. An explicit refresh or filter change consumes pending text immediately. Reconnecting reloads recent folders and the current catalog. [Catalog tests](../../../../../packages/legacy/web/test/extensions.catalog.test.ts) cover obsolete replies and duplicate refreshes.

[useExtensionSheet](../../../../../packages/legacy/web/app/composables/extensions/useExtensionSheet.ts) resolves the title, status, description, diagnostics and ordered actions in one exhaustive switch. [Skill actions](../../../../../packages/legacy/web/app/composables/extensions/useSkillActions.ts) and [plugin actions](../../../../../packages/legacy/web/app/composables/extensions/usePluginActions.ts) own available commands for each skill, plugin and marketplace. [Shared commands](../../../../../packages/legacy/web/app/lib/extensions/commands.ts) build labels and add Open and removal separators only in row menus. Approval stays in the sheet. Built-in sources keep a disabled Update in the menu and no footer in the sheet. [Tests](../../../../../packages/legacy/web/test/extensions.detail.test.ts) cover the policy differences.

All five target kinds produce one typed summary. Status, description, facts and diagnostics share a single layout. [Section](../../../../../packages/legacy/web/app/components/extensions/Section.vue) gives audits, capabilities, providers and files named regions. Previews and installed plugins share the contents view. Only previews add the pre-install execution warning.

[useConnectorForm](../../../../../packages/legacy/web/app/composables/extensions/useConnectorForm.ts) owns detached transport fields, destination eligibility and write-only secret changes. The form renders UiField controls. [useConnectorServer](../../../../../packages/legacy/web/app/composables/extensions/useConnectorServer.ts) owns permission, tool rule and account actions. [useConnectorChanges](../../../../../packages/legacy/web/app/composables/extensions/useConnectorChanges.ts) binds both editors to a connection and selection, ignores repeated submissions and retires late success or failure on replacement. The extensions store checks the base version for edits and both enable switches. A conflict no longer signals success.

## Catalog RPCs

The [extensions store](../../../../../packages/legacy/web/app/stores/extensions.store.ts) resolves [ExtensionsService](../../../../../packages/legacy/web/app/gen/harness/agent/v1/extensions_pb.ts) from the active connection for each call. Discovery and skill operations consume generated requests directly. Plugin rows require an installed plugin and a normalized status before a view can use them. [Catalog tests](../../../../../packages/legacy/web/test/extensions.store.test.ts) exercise paging, connection changes and matching folders through the generated client.

## Requests from catalog actions

The [extensions store](../../../../../packages/legacy/web/app/stores/extensions.store.ts) resolves generated methods on the active connection when an action runs. PluginService owns approvals, grants, enablement, pinning, removal and marketplace changes. ExtensionsService owns skill details, installation and removal. AgentService inspects and deletes connector configurations, applies trust decisions and writes tool rules. McpService owns sign-in, polling and revocation.

[Plugin commands](../../../../../packages/legacy/web/app/composables/extensions/usePluginActions.ts) submit the hash the user reviewed. [Connector sign-in](../../../../../packages/legacy/web/app/composables/extensions/useConnectorSignIn.ts) keeps the generated flow ID across polls. The store still checks the version supplied with a connector edit and reports conflicts before the caller refreshes the catalog.
