import { readFileSync } from 'node:fs'

const INK = '#112d45'
const BLUE = '#205ea1'
const TEAL = '#006e67'
const VIOLET = '#644496'
const MUTED = '#476279'
const WHITE = '#ffffff'
const TINT = '#f1f6fa'
const names = paths => paths.map(path => path.split('/').at(-1).split('.')[0])
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function canvas() {
  const svg = []
  const rect = (x, y, w, h, color, r = 0) => svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>`)
  function text(x, y, value, size = 25, color = INK, bold = false, anchor = 'start', rotate = 0) {
    svg.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}"${bold ? ' font-weight="bold"' : ''}${rotate ? ' transform="rotate(' + rotate + ' ' + x + ' ' + y + ')"' : ''}>${escape(value)}</text>`)
  }
  function arrow(x, y, end, bottom = y) {
    svg.push(`<path stroke="#54758d" stroke-width="4" fill="none" d="M${x} ${y} L${end} ${bottom}" marker-end="url(#a)"/>`)
  }
  function section(y, id, title, note) {
    rect(60, y, 72, 54, INK, 9)
    text(96, y + 38, id, 29, WHITE, true, 'middle')
    text(154, y + 40, title, 42, INK, true)
    text(3540, y + 37, note, 26, MUTED, false, 'end')
  }
  function panel(x, y, w, h, title, color) {
    rect(x, y, w, h, WHITE, 16)
    rect(x, y, w, 76, color, 16)
    rect(x, y + 50, w, 26, color)
    text(x + 27, y + 50, title, 33, WHITE, true)
  }
  function node(x, y, w, title, note, color = BLUE) {
    rect(x, y, w, 112, WHITE, 13)
    rect(x, y + 12, 7, 88, color, 3)
    text(x + 23, y + 43, title, 29, color, true)
    text(x + 23, y + 83, note, 24, MUTED)
  }
  function finish(height) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="3600" height="${height}" viewBox="0 0 3600 ${height}" role="img" aria-labelledby="title desc">
<title id="title">Harness UI architecture and dependency review</title>
<desc id="desc">Host startup, routes, panel registry, settings, session delivery, component dependencies and module boundaries. A full textual tree follows in the architecture guide.</desc>
<defs><marker id="a" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#54758d"/></marker></defs>
<rect width="3600" height="${height}" fill="#e8f0f6"/>
<g font-family="Arial, Helvetica, sans-serif">
${svg.join('\n')}
</g>
</svg>\n`
  }
  function offset(y) {
    svg.push(`<g transform="translate(0 ${y})">`)
  }
  function endOffset() {
    svg.push('</g>')
  }
  return { rect, text, arrow, section, panel, node, finish, offset, endOffset }
}

function startup(c) {
  c.section(220, '01', 'Startup and host selection', 'app/app.vue   •   initialization paths   •   one active session transport')
  const hosts = [
    ['Desktop · useDesktopStartup', 'authStatus → agentEndpoint', 'connect(url, token)', 'Login and sidecar monitoring'],
    ['Browser', 'browserClientEndpoint', 'useWebConsole or connect', 'Server identity and client draft'],
    ['Editor', 'ideHost → injected endpoint', 'connect → useIdeHost', 'VS Code bridge and hash routes'],
    ['Standalone', 'Runtime config → init', 'createTransport', 'Connect with URL, otherwise mock']
  ]
  for (const [i, [name, before, action, after]] of hosts.entries()) {
    const x = 60 + i * 880
    c.node(x, 305, 840, name, before)
    c.arrow(x + 420, 419, x + 420, 452)
    c.node(x, 460, 840, action, after, TEAL)
  }
  c.rect(60, 600, 3480, 68, INK, 10)
  c.text(1800, 644, 'Connected client     →     initialize     →     listModels     →     refresh sessions     →     ready     •     Server-only web access can start before client initialization.', 29, WHITE, true, 'middle')
}

function channels(c) {
  c.section(708, '02', 'Shared transport and live feedback', 'Read the upper arrows to the right for requests and the lower arrows to the left for return values or callbacks.')
  const rows = [
    ['browser/Pane.vue', 'Address bar and viewport', 'session + size', 'pixels + tabs', 'useSessionBrowser', 'useBrowserSurface.render', 'open(id, size)', 'onFrame / onState', 'browser.store', 'BrowserConnection', 'browser()', 'frame stream'],
    ['terminal/Pane.vue', 'Tabs and selected shell', 'session + cwd', 'tabs + ticket', 'useTerminalTabs', 'Own tab list and selection', 'create / list', 'terminal info', 'terminal.store', 'history.ts · whenOpen', 'terminals()', 'info + ticket'],
    ['terminal/View.vue', 'XTerm display and input', 'id + ticket', 'bytes / exit', 'View mount scope', 'Attach and remove listeners', 'connect(id, ticket)', 'onData / onExit', 'terminal.store', 'TerminalConnection', 'terminals()', 'PTY socket'],
    ['diff/Pane.vue', 'Comparison and visible rows', 'session + base', 'hunks + rows', 'useSessionDiff', 'Keep comparison state', 'diff(id, tag, base)', 'diff response', 'files.store', 'history.ts · whenOpen', 'sessionDiff', 'file changes'],
    ['connections/Form.vue', 'Edit tracker credentials', 'submit', 'pending / error', 'useFormSubmission', 'Run the form save callback', 'saveConnection', 'resolve / reject', 'trackers.store', 'Select active IssuesApi', 'issues()', 'save result']
  ]
  c.rect(2870, 800, 670, 855, INK, 18)
  c.text(3205, 869, 'session.store.ts', 42, WHITE, true, 'middle')
  c.text(3205, 921, 'Active SessionTransport', 29, '#7de3d0', true, 'middle')
  const notes = [
    ['01  /  connection.ts selects a client', 'MockTransport or ConnectTransport', 'A live SSH tunnel can replace the target.'],
    ['02  /  Resolve an operation', 'Domain APIs expose named methods.', 'The view receives data or a connection.'],
    ['03  /  Deliver updates', 'Promises return snapshots. Live handles', 'deliver frames, state or terminal bytes.'],
    ['04  /  Replace the connection', 'connection.store changes its version.', 'Consumers invalidate old work.']
  ]
  for (const [i, [heading, note, extra]] of notes.entries()) {
    const y = 1018 + 157 * i
    c.text(2910, y, heading, 28, '#7de3d0', true)
    c.text(2910, y + 43, note, 25, WHITE)
    c.text(2910, y + 80, extra, 25, WHITE)
  }
  for (const [i, row] of rows.entries()) {
    const y = 800 + 184 * i
    for (const j of [0, 1, 2]) {
      const x = 60 + 940 * j
      c.node(x, y + 4, 600, row[j * 4], row[j * 4 + 1], [BLUE, TEAL, VIOLET][j])
      c.text(x + 767, y + 22, row[j * 4 + 2], 23, INK, true, 'middle')
      c.arrow(x + 606, y + 36, x + 922)
      c.arrow(x + 922, y + 82, x + 613)
      c.text(x + 767, y + 115, row[j * 4 + 3], 23, MUTED, false, 'middle')
    }
  }
  c.text(60, 1694, 'Lifecycle example     •     Closing a terminal tab kills its shell. Unmounting the terminal view closes its connection and releases listeners. The shell can survive the view.', 26, INK, true)
}

function routes(c, graph) {
  const x = 60
  c.panel(x, 790, 1120, 1340, 'Routes   /   app/pages', BLUE)
  const data = [
    ['index', 'Session workspace', 'See composition below'],
    ['artifacts', 'artifacts/Page', 'library · connection · session'],
    ['attempts', 'transcript/Attempts', 'hosts · session'],
    ['extensions', 'extensions/Page', 'extensions'],
    ['inbox', 'inbox/Page', 'inbox · session'],
    ['issues', 'issues/Frame', 'issues'],
    ['knowledge', 'knowledge/Page', 'library · connection'],
    ['scheduled', 'scheduled/Page', 'schedule · session'],
    ['settings', 'Redirect to /?settings=', 'section or appearance']
  ]
  c.text(88, 910, 'URL', 21, MUTED, true)
  c.text(366, 910, 'FEATURE', 21, MUTED, true)
  c.text(714, 910, 'STORE OR DESTINATION', 21, MUTED, true)
  for (const [i, [page, feature, detail]] of data.entries()) {
    const y = 954 + i * 54
    if (!graph.has('app/pages/' + page + '.vue')) throw new Error('Unknown page ' + page)
    if (i % 2 === 0) c.rect(80, y - 34, 1080, 51, TINT)
    c.text(91, y, page === 'index' ? '/' : '/' + page, 25, BLUE, true)
    c.arrow(291, y - 9, 344)
    c.text(366, y, feature, 25, INK, true)
    c.text(714, y, detail, 24, MUTED)
  }
  c.text(88, 1486, 'Inside index.vue', 31, BLUE, true)
  const views = [
    ['app/Sidebar', 'Group history, pins and project badges'],
    ['page/Header', 'SessionHeader supplies actions and shortcuts'],
    ['session/Create', 'Session options, engine and destination'],
    ['composer/Frame', 'Draft, attachments, submit and retry'],
    ['transcript/Frame', 'Messages, tools, requests and output'],
    ['pane/Layout + Host', 'Split geometry and selected panel'],
    ['account/Cloud', 'Cloud account surface'],
    ['remote/Notice', 'Remote session controls']
  ]
  views.forEach(([name, role], i) => {
    c.text(90, 1545 + 59 * i, name, 26, INK, true)
    c.text(440, 1545 + 59 * i, role, 25, MUTED)
  })
  c.text(90, 2060, 'PageFrame reuses the sidebar on secondary routes.', 24, BLUE, true)
  c.text(90, 2097, 'Settings opens over the current workspace.', 24, MUTED)
}

function panes(c, graph) {
  const x = 1240
  const registry = readFileSync(new URL('../../app/lib/panes/registry.ts', import.meta.url), 'utf8')
  const views = readFileSync(new URL('../../app/lib/panes/views.ts', import.meta.url), 'utf8')
  const components = new Map([...views.matchAll(/^ {2}(\w+): .*?import\('~\/components\/(.*?)\.vue'\)/gm)].map(([, key, path]) => [key, path]))
  const entries = [...registry.matchAll(/^ {2}(\w+): \{\n[\s\S]*?width: (\d+)/gm)]
  const owners = {
    details: 'useSessionDestinations · vcs',
    terminal: 'useTerminalTabs → terminal',
    browser: 'useSessionBrowser → browser',
    files: 'useFileWorkspace → files',
    diff: 'useSessionDiff → files',
    sidechat: 'sideChat · session',
    tasks: 'tasks · usePanes',
    agents: 'tasks · agents/History',
    simulator: 'useSessionSimulator → simulator',
    artifact: 'library · connection',
    sentfile: 'useSentFiles · session',
    visual: 'useVisualFrame · session',
    plugin: 'usePluginPane · extensions'
  }
  const lazy = [...graph.get('app/lib/panes/views.ts').values()].filter(kinds => kinds.has('lazy'))
  if (lazy.length !== entries.length) throw new Error('Review lazy panel registration')
  c.panel(x, 790, 1120, 1340, 'Workspace   /   ' + entries.length + ' lazy panels', TEAL)
  c.text(x + 28, 918, 'pane/Host.vue   →   PANE_VIEWS   →   async component', 27, TEAL, true)
  c.text(x + 28, 963, 'The host supplies close, expand and fullscreen behavior where enabled.', 24, MUTED)
  for (const [offset, label] of [[28, 'KEY'], [208, 'COMPONENT'], [486, 'BEHAVIOR OR STORE'], [1006, 'PX']]) c.text(x + offset, 1031, label, 21, MUTED, true)
  for (const [i, [, key, width]] of entries.entries()) {
    const component = components.get(key)
    if (!component) throw new Error('Register a lazy view for ' + key)
    const y = 1085 + 65 * i
    if (!owners[key]) throw new Error('Describe the new pane ' + key)
    if (i % 2 === 0) c.rect(x + 18, y - 40, 1084, 60, TINT)
    c.text(x + 28, y, key, 25, TEAL, true)
    c.text(x + 208, y, component, 24, INK, true)
    c.text(x + 486, y, owners[key], 24, MUTED)
    c.text(x + 1000, y, width, 24, INK, true)
  }
  c.text(x + 28, 1959, 'Shared shell', 29, TEAL, true)
  c.text(x + 28, 2005, 'UiPanel    →    tabs   /   actions   /   toolbar   /   panel body', 26, INK, true)
  c.text(x + 28, 2057, 'UiActivityPanel groups running and finished work for Tasks and Agents.', 24, MUTED)
  c.text(x + 28, 2096, 'PX shows the configured initial width. Split geometry is owned by the host.', 24, MUTED)
}

function settings(c, graph) {
  const x = 2420
  const prefix = 'app/components/settings/'
  const views = [...graph.get(prefix + 'Page.vue').keys()].filter(path => path.startsWith(prefix)).sort()
  c.panel(x, 790, 1120, 1340, 'Settings   /   ' + views.length + ' section components', VIOLET)
  c.text(x + 28, 915, 'Modal.vue   →   Page.vue   →   permitted section', 27, VIOLET, true)
  c.text(x + 28, 961, 'COMPONENT', 21, MUTED, true)
  c.text(x + 431, 961, 'DIRECT STORE READS AND ACTIONS', 21, MUTED, true)
  for (const [i, path] of views.entries()) {
    const y = 1002 + 36 * i
    const owners = names([...graph.get(path).keys()].filter(key => key.startsWith('app/stores/'))).sort()
    if (i % 2 === 0) c.rect(x + 17, y - 26, 1085, 35, TINT)
    c.text(x + 28, y, path.slice(prefix.length, -4), 23, INK, true)
    c.text(x + 431, y, owners.join(' · ') || 'No direct store edge', 23, owners.length ? MUTED : VIOLET)
  }
  c.text(x + 28, 2100, 'Indirect calls through composables appear in the dependency tree.', 23, VIOLET)
}

// These paths describe runtime contracts. Static imports alone cannot recover them.
function interactions(c) {
  c.section(2195, '04', 'How modules communicate', 'Follow each row from the caller to the state change. Arrows show the direction of the handoff.')
  const cols = [60, 924, 1788, 2652]
  const headers = ['Caller and intent', 'Channel and payload', 'Receiver and action', 'Visible result and cleanup']
  const palette = [BLUE, VIOLET, TEAL, INK]
  headers.forEach((title, i) => {
    c.rect(cols[i], 2280, i === 3 ? 888 : 805, 62, palette[i], 10)
    c.text(cols[i] + 22, 2322, title, 29, WHITE, true)
  })
  const flows = [
    ['Sidebar · open settings', 'useSettingsModal.open(section)', 'Vue Router', 'Push ?settings=section, replace on section change', 'SettingsModal → SettingsPage', 'Read isOpen and section from the route', 'Section appears over the current page', 'Close removes the query key. Back restores the route.'],
    ['Transcript selection · reply', 'Selection.vue calls replyWith(text)', 'useQuoteRequests', 'Write text to the quote-reply state', 'useComposerInput', 'Consume the reply in the active session', 'The composer owns the edited draft', 'Clear the consumed quote request.'],
    ['Transcript selection · side chat', 'Selection.vue calls startSideChat(text)', 'useQuoteRequests + usePanes', 'Write quote-side-chat and open the sidechat pane', 'sideChat/Pane.vue', 'Consume the quote for the new chat', 'An independent conversation opens', 'Clear the handoff after the pane receives it.'],
    ['Overview · open terminal', 'details/Pane.vue calls openTerminal(cwd)', 'useTerminalRequests', 'Set terminal-open-request with cwd and counter n', 'useTerminalTabs → terminal store', 'Consume the request and start a tab', 'Terminal opens in the selected folder', 'A consumed request is reset to null.'],
    ['Agent · show a target', 'Session stream carries ShowRequested', 'useShowRequests → useShow', 'Check current session and previously applied IDs', 'usePanes → browser, file or diff pane', 'Publish show-target and open the matching pane', 'Pane focuses the requested content', 'The IDE can handle a file or diff through host.post.'],
    ['Sidebar group · bind folder', 'GroupMenu emits bind(projectId)', 'Sidebar → useFolderProjects', 'Combine the group cwd with the selected project ID', 'issues.store → IssuesApi', 'setFolderLink, then listProjects and listFolderLinks', 'Menu and ticker share resolveFolderLink', 'Discard results from a previous connection.'],
    ['Connection row · change', 'Row emits edit to Catalog.vue', 'Form.vue → useFormSubmission', 'Build a scoped draft with credential presence rules', 'trackers.store → transport.issues()', 'saveConnection or saveKnowledgeConnection', 'Form emits close and calls refresh', 'The list reloads providers and saved connections.'],
    ['Folder import · preview', 'useImportFolder accepts one current path', 'Project or Source → useImportScan', 'Capture the trimmed path and connection revision', 'imports.store → client import API', 'Read the project or source preview', 'Only the matching preview can be used', 'A target change clears the preview and stale error.'],
    ['Server switch · refresh access', 'Session transport changes', 'connection.store', 'Publish a new version or zero on disconnect', 'SettingsPage → useAccess', 'Recheck permissions and read the managed policy', 'UsersFrame remounts for the new server', 'A late policy response cannot replace the new one.'],
    ['Issue card · save', 'Detail.vue sends a patch for the selected ID', 'issues.store → IssuesApi', 'Update the card and await completion', 'Detail.vue → loadDetail', 'Check active scope, connection and selected card', 'Card selection updates related reads', 'A late save cannot reopen a previous card.'],
    ['Extensions · inspect', 'Change the item, working folder or server', 'useExtensionDetail', 'Reset the local result and register watcher cleanup', 'extensions.store', 'Read a skill, external listing or ready connector', 'Detail.vue shows current facts and errors', 'Ignore late success, failure and pending-state updates.'],
    ['Panel toolbar · refresh', 'UiPanel emits refresh to its owning pane', 'Pane.vue binds its local operation', 'Files, diff and simulator call refresh', 'Plugin loads · visual replaces its nonce', 'The same control drives reload or replay', 'The feature owns availability', 'A remote diff hides refresh. Remote files disable it.'],
    ['Connection settings · authorize', 'Catalog.vue or CodeHosts.vue', 'useConnectionAuthorization.ts', 'Bind service, account and current client', 'Tracker or VCS store → browser', 'Start the flow and check its status by ID', 'The owner refreshes the list', 'Closing settings cancels scheduled device checks.'],
    ['Connector detail · sign in', 'McpServer.vue supplies the server ID', 'useConnectorSignIn', 'Bind useConnectionActions to version and ID', 'extensions.store → openExternal', 'Start OAuth, then poll the flow every two seconds', 'Refresh the connected server', 'A replaced sheet cannot open a stale sign-in URL.'],
    ['Transcript · answer a request', 'Permission, question or plan card', 'Session store → requests.ts', 'Send the session ID, request ID and decision', 'Transport → session event stream', 'A resolution event identifies the pending request', 'The reducer clears the matching ID', 'A successful RPC alone does not resolve the card.'],
    ['Code block · run inline', 'ProsePre.vue calls runShell with inline enabled', 'Session store → commands.ts', 'Subscribe and record the command UUID locally', 'Transport → runShellCommand', 'Stream shell events under the same UUID', 'Output appears inside the code block', 'The transcript skips the duplicate shell card.'],
    ['Session list · background refresh', 'A timer or action calls refreshList', 'lifecycle.beginRead → listSessions', 'Track request order for this resource and client', 'list.ts → streams.reconcile', 'Apply metadata or check an active stream', 'Sidebar reflects the accepted list', 'A late poll cannot overwrite a newer success.'],
    ['Startup · choose a client', 'Desktop, IDE or web supplies the endpoint', 'Session store → connection.ts', 'Attach local SSH and check for a live tunnel', 'Selected client → session options', 'Initialize identity, permissions and model list', 'Publish ready after the first list', 'Only the current client may start polling.'],
    ['Model list · startup, settings or focus', 'A provider change calls device.refreshModels', 'options.ts → listModels', 'All three paths share one snapshot sequence', 'lifecycle.ts → accept', 'Check transport identity and successful read order', 'Show the accepted catalog', 'Focus can reconcile a model. Settings only refresh.'],
    ['Open or retry a stream', 'Select a session or reconnect after a failure', 'streams.ts → trimStreams', 'Reserve a slot and keep the selected session', 'subscription.ts → subscribe', 'Register cancellation before receiving controls', 'At most four streams stay open', 'A stream evicted for capacity uses list polling.'],
    ['Stream · change of event log', 'A control frame carries a different log ID', 'replay.ts → restartStream(true)', 'Discard the previous log and its queued events', 'streams.ts → subscription.ts', 'Create a clean snapshot and replay from zero', 'Transcript follows the replacement log', 'A late stop handle closes only its original stream.'],
    ['Read a closed session', 'A file or terminal read reports “not open”', 'history.ts → whenOpen', 'Request a single resume for this session ID', 'lifecycle.ts → createSession', 'Share the pending request within this window', 'Each caller retries its own read once', 'Another window has an independent resume.'],
    ['Sent file · read stored bytes', 'useSentFiles requests an object by digest', 'objects.ts → createObjectTicket', 'Concurrent readers share one pending ticket', 'Selected client → object URL', 'Fetch bytes only for the original ticket binding', 'File preview receives the bytes', 'Release the binding on client change or disposal.'],
    ['Review · create a pull request', 'Details opens the form with the session ID', 'usePullRequest → VCS store', 'Load a proposal and edit the local fields', 'createPullRequest → provider result', 'Send a snapshot and await the link', 'Success offers a link to the request', 'An older result cannot close a reopened dialog.'],
    ['Create · submit or fork', 'Create.vue supplies choices and a draft', 'useSessionLaunch → creation.ts', 'Translate options or a transcript checkpoint', 'createAndOpen → session index', 'Install once before selecting the ID', 'Open the new transcript', 'Reject replies from a replaced client.'],
    ['Host · wait for work', 'The draft submits a repository and prompt', 'useSessionLaunch → hosts store', 'Poll while work is queued or preparing', 'Work ID → session ID', 'Refresh the list before replacing the URL', 'Remove the creation parameters', 'Closing the draft stops local polling.'],
    ['Selection · enter a transcript', 'Search, sidebar, menu, inbox or issue', 'useSessionNavigation', 'Select a known ID or await a linked load', 'Session store → currentId', 'Leave the new form or a secondary route', 'Show the selected transcript', 'usePanes restores panels per session.'],
    ['Sidebar · group sessions', 'The store supplies non-archived rows', 'useSidebarSections → tree.ts', 'Separate pinned rows and group the rest', 'Folder or project → visible roots', 'Apply disclosure and the root limit', 'Sidebar.vue renders the groups', 'A folded parent hides its descendants.'],
    ['Metadata · edit during polling', 'Rename or pin while a list read is pending', 'metadata.ts → updateSession', 'Track pending edits by field', 'list.ts → mergeMetadata', 'Merge only eligible fields from the poll', 'Keep the latest applicable edit', 'A pin reply cannot undo a newer title.'],
    ['Turn · stop and recover', 'The user interrupts an active turn', 'turnActions.ts → interrupt', 'Capture the session, client and start time', 'Idle reply or four-second check', 'turnState.ts excludes pending requests', 'Settle or restart the same stream', 'A later turn keeps its own subscription.'],
    ['Device · change remote starts', 'Remote.vue updates the local switch', 'preferences.ts → updateDeviceSettings', 'Sequence reads and saves together', 'Session snapshot → device store', 'Editors receive a detached settings value', 'Refresh the switch and settings', 'Roll back a refusal only for the same edit.'],
    ['Domain stores · select a client', 'Pinia creates a store in the active window', 'useSessionClient → session.store', 'Bind the window once during setup', 'client() → current transport', 'Resolve again on every required operation', 'Return the domain result', 'Optional calls retain their own fallback.'],
    ['Settings · list connections', 'Page keys Catalog.vue by service', 'useConnectionCatalog → trackers', 'Load service capabilities and connections', 'Device and company groups', 'Group by scope and include retired providers', 'Row.vue emits a user action', 'Only admins edit company rows.'],
    ['Providers · add a connection', 'Models or Search supplies presets', 'provider/Group → Connect', 'Check scope before listing and submission', 'Providers store → create', 'Submit one draft, then refresh the list', 'Open the newly created card', 'Unknown presets remain under Custom.'],
    ['Providers · update preferences', 'Search or classifier prepares an edit', 'useProviderSettings → client', 'Publish the optimistic choice locally', 'Apply the reply or roll back', 'Check the active connection generation', 'Display the effective provider', 'Old errors cannot replace a new choice.'],
    ['Machine settings · edit limits', 'Frame separates hosts and runners', 'Config.vue → UiInput', 'Keep numeric text and empty fields distinct', 'runnerConfigFromForm → hosts', 'Convert CPU, memory and time units', 'Refresh the machine list', 'A placeholder never sets a server value.'],
    ['Settings · show a one-time value', 'The creator keeps the returned value', 'Secret.vue → useCopyText', 'Copy the value only on a user action', 'Clipboard → notification', 'Keep the value out of the error message', 'Done → creator clears its value', 'The display keeps no second copy.'],
    ['Activity · read live work', 'The reducer updates ordered task IDs', 'activity.ts → running predicate', 'Resolve known tasks and queued agents', 'UiActivityPanel and Details', 'Render full rows or compact summaries', 'Plan items count linked work', 'Each panel clears finished rows locally.'],
    ['Issues · edit a project or board', 'The caller supplies allowed operations', 'Editor.vue → useFormSubmission', 'Lock save and delete together', 'Draft owner → issues store', 'Keep each domain payload in its form', 'Success closes the editor', 'A failed request leaves the draft visible.'],
    ['Transcript · respond to a device', 'Computer or Skill prepares a decision', 'useDeviceRequest → useFormSubmission', 'Check local access and lock both actions', 'Device store → active client', 'Send application IDs or the edited skill', 'Session event resolves the card', 'A failed send leaves the request available.'],
    ['Composer · choose a mode', 'SessionControls reads the agent policy', 'Picker.vue → UiOption', 'List allowed modes in one open popover', 'SessionControls → store', 'Apply the selected mode to this session', 'Reflect the selected value', 'No agent modes means no mode picker.'],
    ['Settings · open sessions', 'Sections ask for preferences on mount', 'Preferences store', 'Share one in-flight request', 'Session client', 'Read preferences for the active connection', 'Section fields', 'Each group selects its own values.'],
    ['Settings · edit one field', 'Tools, compaction or pull requests', 'usePreferenceFields', 'Lock only the submitted key', 'Preferences store', 'Send a one-key patch', 'Accept or restore one field', 'Leave unrelated edits in place.'],
    ['Settings · change agent limits', 'Edit one of five numeric controls', 'Agents.vue', 'Keep the previously accepted batch', 'Preferences store', 'Send all five limits together', 'Unlock the group', 'Restore the batch if the update fails.'],
    ['Settings · open provider lists', 'Model and search sections need connections', 'useProviderCatalog', 'Track the latest load for the view', 'Providers store', 'Share reads and retain presets per client', 'Provider groups', 'Refresh connections after changes.'],
    ['Settings · test a provider', 'Header exposes connected actions', 'useProviderCard', 'Guard the active test', 'Provider operation', 'Test the selected connection', 'Card status', 'Show the result beside the provider.'],
    ['Settings · save sign-in changes', 'LDAP, SSO or provisioning editor', 'useIdentitySettings', 'Check access and initial load', 'Form submission', 'Lock the active form until completion', 'SSO editor', 'Keep rejected changes available for retry.'],
    ['Settings · change a role', 'Roles saves a directory change', 'Directory refresh', 'Read the updated roles once', 'Role editor', 'Display the returned list', 'Role selectors', 'Reuse the result for picker choices.'],
    ['Settings · view policy', 'Page loads the effective policy', 'Policy frame', 'Receive the snapshot from Page', 'Read-only view', 'Render the supplied values', 'Policy summary', 'No second effective-policy request.'],
    ['Settings · run an import', 'Source or Claude creates the request', 'useImportRun', 'Track one active handle and progress', 'Run.vue', 'Show the report and retry action', 'Claude session refresh', 'Include partial work after cancellation.'],
    ['Settings · change password', 'Local accounts open Password.vue', 'useFormSubmission', 'Protect the password request', 'Profile.vue', 'Handle successful completion', 'Device list', 'Refresh devices after the change.'],
    ['Store · call a named operation', 'The feature calls an allowed method', 'bindOperations', 'Resolve the service at the time of use', 'Service method', 'Preserve arguments and receiver', 'Caller', 'Return the original result or stream handle.'],
    ['Settings · read permissions', 'Several sections request access', 'Access store', 'Share one read for this connection', 'Reconnect', 'Retire outstanding reads together', 'Permission controls', 'Ignore grants from a previous connection.'],
    ['Directory · expand a row', 'User, group or role summary', 'UiDisclosureRow', 'Emit a toggle from a native button', 'Directory editor', 'Select a row and prepare its draft', 'Details slot', 'Closing the row unmounts its contents.'],
    ['Settings · change image roles', 'Select an image model role', 'ImageRoles.vue', 'Emit an updated list of role IDs', 'useImageModelEditors', 'Update a draft or save an existing model', 'Model settings', 'Saved roles follow the accepted response.'],
    ['Usage · change filters', 'Choose another range or account', 'useUsageReport', 'Read the latest filters after access resolves', 'Usage store', 'Read personal or administrative totals', 'UsageTable.vue', 'Only the latest report supplies rows.'],
    ['Schedule · poll tasks', 'Refresh every five seconds', 'useScheduleList', 'Skip active commands and history loads', 'Schedule store', 'Share pending reads and force after writes', 'Scheduled page', 'Reconnect with fresh locks and notices'],
    ['Extensions · follow plugin link', 'Open a plugin by ID and folder', 'Extensions store', 'Check the matching catalog first', 'Missing entry', 'Query without replacing the visible list', 'Plugin details', 'Open only while the request is current.'],
    ['Settings · change a toggle', 'Policy, sessions or computer use', 'UiSettingsToggle', 'Associate the switch with a label', 'Feature owner', 'Choose the draft or device setting', 'Save boundary', 'Apply the policy or per-field lock.'],
    ['Hosts · register a machine', 'Machine and runner sections share fields', 'Registration.vue', 'Emit add after local validation', 'useHostSettings', 'Guard the registration and refresh', 'Machine section', 'Show the returned token only once.'],
    ['Account · submit a code', 'Enroll, deactivate or replace codes', 'Mfa.vue', 'Lock the selected operation', 'Enterprise store', 'Send one request for this submission', 'Authenticator status', 'Refresh on success or keep the draft.'],
    ['Models · inspect an agent', 'ACP settings filters the registry', 'Session options', 'Share agent data and model probes', 'ACP operation', 'Return the updated registry entry', 'Session store', 'Replace the entry for all consumers.'],
    ['Speech · choose a voice', 'Change the active provider or model', 'useSpeechChoices', 'Show the bundled voices immediately', 'Speech store', 'Discover optional provider voices', 'Voice selector', 'Ignore replies for obsolete choices.'],
    ['Audit · edit filters', 'Clear the previous cursor immediately', 'useAuditEvents → useAuditLog', 'Debounce event filters for 250 ms', 'Enterprise store', 'Read a page with the selected filters', 'Audit rows', 'Only the current revision may append.'],
    ['Settings · choose an option', 'Use a single labeled selection row', 'UiSettingsSelect', 'Return the selected string', 'Section owner', 'Convert a size or threshold if needed', 'Local or server setting', 'Keep persistence outside the UI kit.'],
    ['About · copy diagnostics', 'Request the current report', 'useAboutActions', 'Choose the requested action', 'Device store', 'Read diagnostics on demand', 'Clipboard', 'Only the report text is copied.'],
    ['Model · save a price', 'Edit a detached price draft', 'useModelPricing', 'Keep zero distinct from an omitted price', 'Provider action', 'Commit the saved or accepted price', 'Model editor', 'Keep any newer editor open.'],
    ['Session · connect', 'Select the active client', 'Initialize', 'Read identity, modes and model data once', 'Catalog', 'Map current models or legacy IDs', 'Session list', 'Publish readiness after the list arrives'],
    ['Account · open settings', 'Menu and editor request a profile', 'Account store', 'Join an outstanding profile read', 'GetMe', 'Refresh a completed snapshot on reopen', 'Shared profile', 'Update both views from the same result'],
    ['Files · select a preview', 'Open, pin or restore the active tab', 'useFileTabs', 'Join the pending read for this path', 'File client', 'Revalidate later selections with ETag', 'Preview', 'Accept only the current response'],
    ['Artifacts · browse a session', 'Open a pane or catalog page', 'useArtifactList', 'Refresh rows within the current scope', 'Selection', 'Keep the choice local to each surface', 'UiPanel', 'Wrap version and access actions as needed'],
    ['Chat · choose a model', 'Open the shared UiPicker', 'Side chat', 'Create a tab if none is active', 'Controller', 'Apply choices to the selected tab', 'Side chat footer', 'Show the active selection in the trigger'],
    ['Inbox or transcript · respond', 'Choose a permission, plan or answer', 'requestReplies', 'Map shared choices to protocol values', 'Session transport', 'Keep optional fields specific to the caller', 'Pending transcript item', 'Wait for the stream to resolve it'],
    ['Issues · select a project', 'Choose a project or a saved view', 'useIssueList', 'Cancel delayed search on project change', 'Issues store', 'Read the list independently of board data', 'List view', 'Show the current result or a retry action'],
    ['Environment · recent folders', 'Session, import, extension or schedule', 'Environment store', 'Join reads on the active connection', 'Client', 'List recently used folders once', 'Caller', 'Use its own projection and error handling'],
    ['Visual · send a message', 'Card or pane receives a frame event', 'useVisualFrame', 'Check the source window and current nonce', 'Session store', 'Send the text with the visual ID', 'Transcript', 'Display the message in the owning session'],
    ['Browser or terminal · connect', 'Request a fresh ticket', 'Connection', 'Choose protocol and service endpoint', 'Agent socket', 'Bind callbacks and open the binary stream', 'Feature connection', 'Own replay, retries and queue limits'],
    ['Issue editors · choose a tracker', 'Board or project requests connections', 'Tracker store', 'Share the pending catalog with settings', 'useTrackerChoices', 'Filter by target and preserve scope keys', 'Editor', 'Keep disabled board bindings visible'],
    ['Session · choose a host', 'Select a machine or Cloud', 'useSessionHost', 'Keep one checkout draft for both menus', 'useSessionLaunch', 'Normalize repository and base ref', 'Hosts store', 'Start the requested work once'],
    ['Chat · choose effort', 'Read model or agent levels', 'UiLevelSlider', 'Map the native range to a stable ID', 'Session controls or side chat', 'Emit the ID to the owning controller', 'Active model', 'Keep the provider’s ordering and labels'],
    ['Session · finish a turn', 'Receive the end event or recover idle', 'Reducer', 'Distinguish recovery from interruption', 'clearTurn', 'Release pending prompts and streaming flags', 'Transcript', 'Preserve live subagents on parent interrupt'],
    ['Import · choose sections', 'Retain the selection for each source', 'Import actions', 'Send enabled choices to the source', 'Source adapter', 'Assemble a typed request', 'Shared import stream', 'Preserve progress order and final counts'],
    ['Speech · preview a voice', 'Start a provider synthesis', 'Speech player', 'Keep one handle per playback channel', 'Audio element', 'Play only the current result', 'Preview teardown', 'Cancel the pending read or release its URL'],
    ['Files · render a local preview', 'Watch the current document', 'createFilePreview', 'Register cleanup before loading bytes', 'Viewer', 'Use a URL owned by this read', 'Selection or unmount', 'Revoke it and discard late responses'],
    ['Tool · expand output', 'Toggle the output disclosure', 'Shell or Call', 'Choose initial folding and status', 'Output', 'Render token lines and streaming caret', 'Shell slot', 'Append errors and truncation details'],
    ['Panes · mount a view', 'Resolve a persisted key', 'Pane registry', 'Read metadata without loading a view', 'Pane host', 'Select a lazy component from PANE_VIEWS', 'Pane content', 'Receive host controls and session state'],
    ['Diff · change layout', 'Select split or unified display', 'Patch rows', 'Project both sides and preserve hunk IDs', 'Review anchors', 'Resolve each comment once per patch', 'Diff view', 'Share line numbers across layouts'],
    ['Context · expand details', 'Select a session and model', 'resolveSessionContext', 'Combine model and agent capacity', 'Context breakdown', 'Count categories for the active session', 'Details meter', 'Prefer measured usage including zero'],
    ['Host choices · concurrent reads', 'Schedules and settings request machines', 'Hosts store', 'Separate personal and admin readers', 'Connection version', 'Drop late results after reconnect', 'Directory refresh', 'Replace the pending read after edits'],
    ['Attempts · compare results', 'Select a group or change its attempts', 'Group polling', 'Keep one active selection', 'Hosts store', 'Retrieve the requested group', 'Comparison panel', 'Ignore stale results and notices'],
    ['Account · switch servers', 'The menu stays open during a switch', 'Connection version', 'Retire the previous profile read', 'Account store', 'Read the new server profile', 'Account menu', 'Apply only the current result'],
    ['Preview · inspect or edit', 'Gallery and attachment editor', 'UiModal · fullscreen', 'Keep focus inside the preview', 'Local key handlers', 'Navigate, undo or cancel nested input', 'Dismissal', 'Restore focus to the opener'],
    ['SSO · update provider', 'Keep a separate recovery login draft', 'Directory refresh', 'Reload available providers', 'Requirement check', 'Read only when the draft is clean', 'Policy editor', 'Preserve edits made during the read'],
    ['Schedule · first visit', 'List reports scheduling disabled', 'Schedule store', 'Enable once on this connection', 'Preferences store', 'Invalidate the earlier preference read', 'Next settings reader', 'Request the updated preference'],
    ['Account · create user', 'UiField labels shared inputs', 'User editor', 'Keep validation and local constraints', 'Submission lock', 'Send the captured draft once', 'Directory refresh', 'Close only the submitted editor'],
    ['Policy · update restrictions', 'Four sections reuse Entries', 'usePolicyForm', 'Snapshot lists, limits and tool choices', 'Enterprise store', 'Save normalized lists and limits', 'Accepted draft', 'Retain fields edited during the request'],
    ['Usage · select Everyone', 'Select the 90-day range', 'useUsageReport', 'Join the account picker read', 'Usage store', 'Fetch one report with account rows', 'Account picker', 'Prefer a later range including empty rows'],
    ['Inbox · load more', 'Request the next page of a group', 'Inbox store', 'Buffer changes during a pending page', 'Live stream', 'Apply changes as they arrive', 'Page completion', 'Replay changes over the received rows'],
    ['Side chat · ask again', 'A final answer releases the composer', 'Question stream', 'Keep one handle for this question', 'Delayed stop response', 'Compare the original and current handle', 'New question', 'Preserve its answer and cancellation'],
    ['Global search · change servers', 'Search modal keeps the query', 'useSearchResults', 'Retire each previous result group', 'Search store', 'Read files now and debounce other hits', 'Results', 'Bind files to the selected local session'],
    ['Knowledge · import a file', 'Select text for a new document', 'useKnowledgeEditor', 'Bind the read to the current draft', 'Local file', 'Decode the last selection as UTF-8', 'Document save', 'Refresh without closing a newer draft'],
    ['Profile · replace avatar', 'Select an image for the signed-in user', 'useAccountProfile', 'Serialize name edits, removal and upload', 'Avatar conversion', 'Check the original connection version', 'Account store', 'Update only the original account'],
    ['Model defaults · edit a role', 'Choose a server model', 'Slots editor', 'Preserve the hidden plan role', 'Providers store', 'Write the selection once', 'Device store', 'Refresh models before unlocking'],
    ['Session · permission modes', 'Session startup and policy changes', 'Session protocol', 'Map names to generated enum values', 'Policy and options', 'Share the same conversion table', 'Event reducer', 'Decode changes for the transcript'],
    ['Cloud · display worker state', 'Host service and session snapshots', 'Session protocol', 'Translate shared environment states', 'Hosts and session views', 'Use the same cloud labels', 'Unknown state', 'Leave local environments unlabeled'],
    ['Settings · save group quotas', 'Keep the draft in the quota editor', 'Groups', 'Submit only the selected role or group', 'Enterprise store', 'Write limits before refreshing', 'Quota editor', 'Retain the initial draft after rejection'],
    ['Panel · open fullscreen', 'Pane host requests Back navigation', 'PageHeader', 'Apply the drag region and window inset', 'UI kit', 'Render the accessible action', 'Pane host', 'Own exit and Escape handling'],
    ['Transcript · rewind', 'Live or replayed checkpoint event', 'Session reducer', 'Check mode before changing rows', 'transcript/items.ts', 'Trim from the prompt and rebuild positions', 'Reducer appends the marker', 'Code-only rewind retains the conversation'],
    ['Transcript · run progress', 'Reducer receives a hook or setup update', 'transcript/runs.ts', 'Convert wire status and output to a snapshot', 'transcriptItems.upsertRun', 'Update by kind and ID in the same position', 'Event.vue or Worktree.vue', 'Render the latest state on the original row'],
    ['Extensions · skill commands', 'YoursSkills menu or detail sheet', 'useSkillActions', 'Use catalog or confirmed sheet flags', 'Extensions store', 'Send the inspected hash for installation', 'useExtensionDetail', 'Select the skill only in the original sheet'],
    ['Extensions · next page', 'Discover.vue sends the section and cursor', 'Extensions store', 'Publish only the latest discovery query', 'discovery.ts', 'Share one request for the current section', 'Discover.vue', 'Replace cards and release the old retry state'],
    ['Issues · choose a board', 'Frame opens or changes workspace', 'useIssueWorkspace', 'Select project and stop obsolete navigation', 'Issues store', 'Read boards and cards by resource revision', 'Frame.vue', 'Render current cards and keep list independent'],
    ['Issues · inline creation', 'Enter a board, view or card name', 'useIssueCreation', 'Lock one draft and capture the input', 'Issues store', 'Create the entity using the selected scope', 'Frame.vue', 'Keep newer edits and refresh the collection'],
    ['External navigation · commands', 'Tracker, PR, verification or release URL', 'AppExternalLink', 'Keep button content and native semantics', 'Platform opener', 'Validate web destinations or call the host', 'System browser or desktop settings', 'Do not submit the surrounding form'],
    ['Session · initialize a draft', 'Select project, issue and destination', 'useSessionDraft', 'Combine options, folder and prepared issue', 'useSessionLaunch', 'Cancel stale attachment reads', 'Session and host stores', 'Bind the first message to its connection'],
    ['Composer · complete text', 'Type a slash command or mention', 'useComposerSuggestions', 'Retire old rows before lookup', 'Keyboard and pointer actions', 'Accept only a current option', 'Box.vue', 'Leave input composition to the IME'],
    ['Folder selection · shared dialog', 'Import, composer, session, setup or catalog', 'useFolderPicker', 'Bind a native dialog to its directory', 'Desktop or browser fallback', 'Ignore retired replies and cancellation', 'Owning draft', 'Apply a path only to its original scope'],
    ['Environment · edit a session', 'Open a session workspace', 'useEnvironmentForm', 'Load a detached draft and row branches', 'Environment store', 'Update editable fields from one snapshot', 'Modal.vue', 'Close only if the saved draft still matches'],
    ['Extensions · search and filter', 'Page.vue combines tab and project', 'useExtensionFilters', 'Separate local narrowing from discovery', 'useExtensionCatalog', 'Batch filters and debounce typed queries', 'Extensions store', 'Reject responses from old catalog requests'],
    ['Extensions · inspect a target', 'Select one of five catalog item types', 'useExtensionSheet', 'Build one summary and ordered action list', 'Section.vue and footer', 'Expose policy and busy state', 'Skill or plugin actions', 'Keep navigation separate from mutations'],
    ['Issues · edit a saved view', 'Select filters or an existing view', 'useIssueList', 'Share one filter across list and save', 'Issues store', 'Refresh once after a card change', 'Frame.vue', 'Lock just the view pending removal'],
    ['Desktop · authenticate', 'Choose a server and request a code', 'useDesktopSignIn', 'Scope callbacks to one login attempt', 'Desktop login adapter', 'Subscribe before command invocation', 'Application startup', 'Release obsolete or rejected listeners'],
    ['Transcript · assistant replies', 'Receive deltas and final snapshots', 'assistantMessages', 'Group calls and time each thinking block', 'transcriptItems', 'Apply the row or return the rewound suffix', 'Session reducer', 'Keep tool groups with surviving rows'],
    ['SSO · test and save', 'Edit OIDC or SAML mappings', 'useSsoProviderForm', 'Build an isolated provider request', 'Enterprise store', 'Return checks or an assigned provider ID', 'Provider editor', 'Expire checks on edit and keep newer fields'],
    ['Directory · reset a password', 'Select an account and edit a password', 'useUserActions', 'Bind the write to the selected draft', 'Users store', 'Reset credentials for that account', 'Expanded account', 'Clear only the submitted password draft'],
    ['Remote · change a bot', 'Keep destination edits in useRemoteSettings', 'useChatBotForm', 'Lock bot changes through refresh', 'Remote store', 'Save or remove and reload identities', 'Chat directory', 'Keep the current destination draft'],
    ['Speech · mutate a model', 'Install or remove a local model', 'useSpeechProviders', 'Track progress and lock that model', 'Speech store', 'Refresh providers and local models', 'Frame.vue', 'Keep newer preferences and catalog results'],
    ['Image models · edit prices', 'Enter image and token prices', 'useImageModelEditors', 'Share a lock with role changes', 'Images store', 'Update prices on the selected model', 'Pricing editor', 'Close only after its own accepted write'],
    ['Computer · change a profile', 'Choose tiers or app overrides', 'useComputerSettings', 'Queue focus checks while writing', 'Device store', 'Apply the patch and return device status', 'Permission controls', 'Share manual and focus refreshes'],
    ['Composer · annotate an image', 'Draw or edit text in AttachmentPreview', 'useAttachmentEditor', 'Convert stage coordinates to pixels', 'Canvas export', 'Encode committed shapes and text', 'useComposerAttachments', 'Replace the file and thumbnail URL'],
    ['Sidebar · rename a session', 'Edit a title in the selected row', 'useSidebarActions', 'Bind the draft to the current server', 'Connection version', 'Retire old drafts before blur', 'Session store', 'Rename only the current session ID'],
    ['Transcript · inspect a tool', 'Expand a standalone call or grouped row', 'useToolHeader', 'Share command locks, labels and timing', 'useToolCall', 'Choose a body and resolve the target', 'useShow', 'Open a supported pane or IDE file'],
    ['Sent file · preview', 'Select a session and file', 'useSentFilePreview', 'Bind the reader to both selections', 'useSentFiles', 'Read and decode the selected object', 'Preview cleanup', 'Release old URLs and reject late bytes'],
    ['Terminal · attach a screen', 'View starts a new replay', 'useTerminalScreen', 'Clear buffered output before reattach', 'xterm renderer', 'Write only the current replay', 'Pane teardown', 'Release subscriptions and pending paint'],
    ['Audit · export events', 'Choose filters and request CSV', 'useAuditEvents', 'Capture a separate filter snapshot', 'Enterprise store', 'Return CSV and truncation status', 'Download adapter', 'Save CSV without moving the page cursor'],
    ['Browser · switch tabs', 'An agent switches tabs during editing', 'useBrowserNavigation', 'Match the address draft to the active tab', 'useSessionBrowser', 'Resolve the current browser connection', 'Toolbar', 'Copy the real URL or submit edited text'],
    ['Side chat · first question', 'First message or model selection', 'useSideChat', 'Bind a controller to the active session', 'SideChatController', 'Join one initial creation request', 'Tab strip', 'Preserve new tabs on late list replies'],
    ['Simulator · send input', 'Press or type on the active image', 'createSimulatorInput', 'Track pointer identity and text batches', 'useSessionSimulator', 'Dispatch through the active device', 'Stream teardown', 'Drop partial input on device change'],
    ['Artifacts · change versions', 'Viewer selects an artifact and version', 'useArtifactViewer', 'Clear stale text and PDF URLs', 'Library store', 'Read content for the selected version', 'Preview', 'Retain acknowledged title and access'],
    ['Diff · anchor a review', 'Select a line or edit an existing note', 'useDiffComments', 'Match side and text by nearest line', 'locateAnchor', 'Resolve equal distance by original hunk', 'View.vue', 'Keep unmatched drafts above the patch'],
    ['Issues · save a comment', 'Edit one card in the detail panel', 'useIssueDrafts', 'Lock the input and capture its text', 'useIssueDetail', 'Check selection after write and refresh', 'Issue panel', 'Keep edits typed during submission'],
    ['Code hosts · refresh', 'Edit GitLab or reconnect', 'useCodeHosts', 'Load CLI and personal rows independently', 'useConnectionActions', 'Retire stale role and directory reads', 'VCS store', 'Fetch global rows only for active admins'],
    ['ACP · sign in', 'Choose an installed agent', 'useAcpRegistry', 'Lock commands per agent and connection', 'ACP store', 'Authenticate or verify the login', 'Session registry', 'Accept the agent and track model probes'],
    ['Models · discover offers', 'Open a catalog or replace its primary key', 'useProviderModels', 'Share discovery and lock each upstream', 'Provider store', 'Add an offer or a manual ID once', 'Model card', 'Keep later text after a completed add'],
    ['Providers · replace credentials', 'Submit a model or search connection', 'useProviderCard', 'Clear the check after an accepted save', 'useConnectionActions', 'Retire late test results and errors', 'Provider header', 'Allow testing the new key immediately'],
    ['Session · move to a host', 'Select a new destination', 'useSessionMove', 'Retire approval from the previous host', 'Hosts store', 'Check working turn and current branch', 'Move dialog', 'Allow only the matching check'],
    ['Connections · edit credentials', 'Change a connection draft', 'useConnectionForm', 'Invalidate obsolete checks', 'Connection operation', 'Bind save to the active server', 'Feedback', 'Show results for this draft only'],
    ['Import · cancel a run', 'Start a Claude or source import', 'useImportForm', 'Bind progress to the current run', 'Import handle', 'Cancel once and retire callbacks', 'Preview', 'Let a new attempt own its progress'],
    ['Artifacts · load previews', 'Grid and list request thumbnails', 'useArtifactCatalog', 'Serialize screenshots per connection', 'Thumbnail ticket', 'Use the selected version', 'Catalog rows', 'Keep valid previews across filters'],
    ['Search · choose a hit', 'Edit a query during a lookup', 'useSearchResults', 'Retire old entries before debounce', 'useSearchPalette', 'Track selection by identity', 'Modal.vue', 'Activate only current rows'],
    ['Account · revoke a device', 'Confirm a device twice', 'useAccountDevices', 'Lock that device during revocation', 'Account store', 'Sign out the selected device', 'Profile.vue', 'Reject older device lists'],
    ['Composer · retry a submission', 'Choose Retry while editing new text', 'useComposerSubmission', 'Consume the failed snapshot once', 'Original session', 'Dispatch only on its own connection', 'Frame.vue', 'Keep the new draft intact'],
    ['Transcript · select a chapter', 'Chapters emits the message ID', 'useTranscriptViewport', 'Expand history for one transcript', 'Mounted rows', 'Verify the session after rendering', 'Scroll container', 'Jump only inside the active frame'],
    ['Inbox · reconnect', 'A watch ends or loses its connection', 'watchInbox', 'Retire callbacks and wait two seconds', 'waitForPoll', 'Cancel on stop or store disposal', 'Inbox store', 'Refresh all groups before watching'],
    ['Identity · test LDAP', 'Choose connection or user lookup', 'useLdapForm', 'Snapshot mappings and directory inputs', 'useIdentitySettings', 'Check access and share the test lock', 'LDAP panel', 'Separate test feedback from saving'],
    ['Images · remove a model', 'Select an editable server model', 'useImageSettings', 'Lock the catalog during removal', 'Images and preferences stores', 'Reload server and account choices', 'Images.vue', 'Preserve local provider and draft'],
    ['Policy · read effective limits', 'Open Organization rules or Sessions', 'Policy definitions', 'Share ordering and field keys', 'resolvePolicyRows', 'Distinguish absent, empty and false', 'Notice.vue', 'Render the applicable rows'],
    ['Composer · send input', 'Enter, dictation, Send or Queue', 'useComposerField', 'Respect IME and completion selection', 'Content and attachment checks', 'Block pending reads and submissions', 'Box.vue', 'Dispatch the current action once'],
    ['Users · edit during a search', 'Change a role or account status', 'useUserActions', 'Submit the row change', 'useUserDirectory', 'Overlay accepted rows on pending results', 'Directory', 'Keep membership from the current query'],
    ['Schedule · save a trigger', 'Edit a frequency or time', 'useScheduleForm', 'Update cron before taking the snapshot', 'Schedule store', 'Create or update from the detached draft', 'Scheduled list', 'Refresh only the originating connection'],
    ['Issues · move a card', 'Drop a card on a board', 'useIssueWorkspace', 'Lock the move until refresh completes', 'Issues store', 'Refresh board and filtered list', 'Frame.vue', 'Reconcile conflicts on the same board'],
    ['Connectors · change a server', 'Edit a server or switch its enabled state', 'Extensions store', 'Send the version of the original entry', 'MCP update', 'Report conflicts before signaling success', 'Connector view', 'Refresh only the original selection'],
    ['Inbox · answer a request', 'Choose one offered reply', 'useInboxActions', 'Lock alternatives for that session and ID', 'Inbox store', 'Send the selected operation', 'Inbox page', 'Retire old buttons on server change'],
    ['Usage · compare ranges', 'Receive ranked models for a filter', 'createUsageSeries', 'Reserve slots for visible models', 'Chart palette', 'Reuse only unoccupied colours', 'Chart and table', 'Share five colours and one overflow group'],
    ['Speech · edit playback speed', 'Adjust the device or account choice', 'useSpeechChoices', 'Emit a complete typed patch', 'Voice discovery', 'Reuse the current provider and model', 'Kind.vue', 'Keep available voices during edits'],
    ['Files · replace a preview', 'Select a second unpinned file', 'useFileTabs', 'Retire the previous request and ETag', 'File store', 'Load the new path in its session', 'Viewer', 'Ignore late data for a reopened path'],
    ['Session · submit a first message', 'Confirm the folder and model', 'useSessionDraft', 'Snapshot the prompt and options', 'useSessionLaunch', 'Read attachments before creation', 'Session store', 'Send only on the original connection'],
    ['Transcript · display shell output', 'Render a streamed or completed call', 'resolveBashOutput', 'Separate command text and status notes', 'Output.vue', 'Render tokens and streaming cursor', 'Call.vue', 'Reuse the common tool header'],
    ['Hosts · stop a cloud session', 'End a session or remove a container', 'useRunnerDirectory', 'Lock both choices for this session', 'Hosts store', 'Stop the selected session', 'Sessions.vue', 'Refresh on the originating server'],
    ['Issues · test a stage binding', 'Enter a query or field source', 'useTrackerChoices', 'Resolve the scoped tracker reference', 'TrackerBinding', 'Own preview and field suggestions per row', 'BoardForm', 'Preserve results through stage reordering'],
    ['Sidebar · open a row menu', 'Choose a group or session', 'useSidebarActions', 'Keep one menu target', 'RowMenu.vue', 'Share folder actions and confirmation', 'Session commands', 'Ignore composing and repeated shortcuts'],
    ['Browser · move between screens', 'Observe panel size and display scale', 'useBrowserViewport', 'Consume a pending fit on display change', 'Browser connection', 'Send one viewport update', 'useBrowserSurface', 'Map input to the last painted frame'],
    ['Workspace · close a tab', 'Press Delete on the focused tab', 'UiTabs', 'Ignore key repeat and composition', 'Panel owner', 'Close only the requested tab', 'Workspace strip', 'Focus the selected tab after render'],
    ['Provider · change a price', 'Edit a model from Enabled.vue', 'useModelPricing', 'Bind pending state to the submitted rate', 'Provider mutation', 'Save the submitted values', 'Price editor', 'Keep edits entered during the write'],
    ['Remote · select a destination', 'Choose a bot and a chat', 'useRemoteSettings', 'Lock the submitted destination', 'Remote store', 'Apply the selected chat', 'Remote settings', 'Confirm only a matching draft'],
    ['Code hosts · register GitLab', 'Submit a provider form', 'useCodeHosts', 'Require a URL and lock this editor', 'VCS store', 'Register the connection', 'Credentials', 'Preserve edits entered after submission'],
    ['Appearance · choose a font', 'Set a terminal or code font', 'useAppearanceSettings', 'Apply the control on change', 'resolveThemeFont', 'Resolve one font stack', 'Document and theme previews', 'Share the startup font choice'],
    ['Knowledge · save during search', 'Create or remove a document', 'useKnowledgeEditor', 'Complete on the original connection', 'useKnowledgeBrowser', 'Refresh sources and repeat active search', 'Knowledge page', 'Show results for the current query'],
    ['Details · change monitoring', 'Toggle relay or pull request monitoring', 'useSessionDetails', 'Lock the selected control', 'Session operations', 'Update the current session', 'DetailsSection', 'Drop feedback after a session switch'],
    ['Diff · edit a reply', 'Switch between split and unified', 'useDiffComments', 'Keep draft text outside rendered rows', 'DiffThread', 'Emit reply and edit actions', 'DiffDraft', 'Focus the mounted editor']
  ]
  const start = 2362
  const step = 129
  for (const [i, row] of flows.entries()) {
    const y = start + i * step
    for (const [j, x] of cols.entries()) {
      c.node(x, y, j === 3 ? 888 : 805, row[2 * j], row[2 * j + 1], palette[j])
      if (j < 3) c.arrow(x + 811, y + 56, cols[j + 1] - 8)
    }
  }
  return start + flows.length * step + 39
}

const SEQUENCE_TOP = 3820

function sequence(c) {
  c.section(SEQUENCE_TOP, '05', 'One message through the session stream', 'Normal composer mode   •   Connect transport   •   time flows downward')
  const lanes = ['composer/Frame.vue', 'Session store → outbox.ts', 'subscription.ts', 'ConnectTransport', 'AgentService', 'reducer.ts + transcript']
  const mid = i => 350 + 580 * i
  c.rect(60, 3900, 3480, 1065, WHITE, 16)
  for (const [i, lane] of lanes.entries()) {
    c.rect(mid(i) - 268, 3920, 536, 69, [BLUE, TEAL, TEAL, VIOLET, VIOLET, BLUE][i], 10)
    c.text(mid(i), 3965, lane, 28, WHITE, true, 'middle')
    c.rect(mid(i) - 1, 3989, 3, 790, '#c0d2df')
  }
  const messages = [
    [0, 1, 'send(id, text, files)', 'Read attachments first. Empty text is allowed when files are present.'],
    [1, 2, 'subscribeSession', 'Ensure the session has a stream before delivering the next message.'],
    [2, 3, 'subscribe(id, lastSeq, handlers)', 'Keep one unsubscribe handle. Resume after the last applied sequence.'],
    [3, 4, 'Subscribe + control', 'Open a server stream with an AbortController.'],
    [1, 3, 'deliver → sendUserMessage', 'Append a sending item keyed by UUID.'],
    [3, 4, 'SendUserMessage', 'Send session ID, UUID, message content and QUEUE delivery.'],
    [4, 1, 'RPC completion', 'Mark sent or remove the rejected item and rethrow.'],
    [4, 3, 'Stream response', 'Frames can arrive before the send promise resolves.'],
    [3, 2, 'onControl / onEvent', 'Track log identity and liveness. Pace deltas and flush before barriers.'],
    [2, 5, 'reduce(snapshot, event)', 'Apply to the replay draft or the live snapshot. Publish replay when ready.'],
    [2, 1, 'onEvent(event, state)', 'Reconcile the outbox, device settings and unread state for other sessions.'],
    [1, 5, 'Reactive session snapshot', 'Render transcript.']
  ]
  for (const [i, [a, b, name, detail]] of messages.entries()) {
    const y = 4040 + i * 64
    const dir = Math.sign(b - a)
    c.arrow(mid(a) + 5 * dir, y, mid(b) - 7 * dir)
    const x = (mid(a) + mid(b)) / 2
    c.rect(x - 221, y - 22, 442, 44, '#edf5fa', 8)
    c.text(x, y + 8, name, 23, INK, true, 'middle')
    const left = Math.min(a, b) >= 2 || b === 5
    const note = left ? 90 : mid(Math.max(a, b)) + 39
    c.rect(note - 6, y - 22, left ? Math.min(mid(a), mid(b)) - 115 : 3510 - note, 44, WHITE)
    c.text(note, y + 8, detail, 23, MUTED)
  }
  c.text(92, 4848, 'Failure', 26, BLUE, true)
  c.text(295, 4848, 'safeSend restores failed text and files. A refused RPC and an accepted message awaiting history have different state.', 25, INK)
  c.text(92, 4911, 'Recovery', 26, BLUE, true)
  c.text(295, 4911, 'A watchdog can restart a stalled subscription. A trimmed stream may finish against its own snapshot. Replacing the log invalidates delayed events.', 25, INK)
}

function matrix(c, graph, paths) {
  const stores = paths.filter(p => p.startsWith('app/stores/'))
  const controls = paths.filter(p => p.startsWith('modules/ui/components/') && p.endsWith('.vue'))
  const folders = [...new Set(paths.filter(p => p.startsWith('app/components/')).map(p => p.split('/')[2]))]
  const columns = [...stores, ...controls]
  const dx = 2990 / columns.length
  const x = i => 540 + dx * i
  c.section(5020, '06', 'Direct dependencies by feature', 'Rows are component directories. Columns are stores and shared controls. Numbers count distinct source files.')
  c.rect(60, 5100, 3480, 1870, WHITE, 16)
  c.rect(540, 5120, stores.length * dx, 54, TEAL, 6)
  c.rect(x(stores.length), 5120, controls.length * dx, 54, VIOLET, 6)
  c.text(567, 5157, 'Pinia stores   /   ' + stores.length, 26, WHITE, true)
  c.text(x(stores.length) + 24, 5157, 'Ui components   /   ' + controls.length, 26, WHITE, true)
  c.text(90, 5250, 'How to read a cell', 27, INK, true)
  c.text(90, 5294, 'A number means a direct import,', 23, MUTED)
  c.text(90, 5327, 'auto-import or template reference.', 23, MUTED)
  c.text(90, 5360, 'A blank can hide an indirect path', 23, MUTED)
  c.text(90, 5393, 'through a composable or another view.', 23, MUTED)
  c.text(90, 5460, 'app/components', 24, BLUE, true)
  c.text(509, 5460, 'Files', 23, MUTED, true, 'end')
  names(columns).forEach((name, i) => {
    c.text(x(i) + dx / 2 + 8, 5464, name, 23, i < stores.length ? TEAL : VIOLET, true, 'start', -90)
  })
  for (const [i, folder] of folders.entries()) {
    const group = paths.filter(path => path.startsWith('app/components/' + folder + '/'))
    const y = 5485 + 42 * i
    if (i % 2 === 0) c.rect(76, y, 3454, 42, TINT)
    c.text(90, y + 29, folder, 23, INK, true)
    c.text(508, y + 29, group.length, 23, MUTED, false, 'end')
    for (const [j, name] of columns.entries()) {
      const count = group.filter(path => graph.get(path).has(name)).length
      if (!count) continue
      const color = j < stores.length ? TEAL : VIOLET
      c.rect(x(j) + 2, y + 2, dx - 4, 38, count > 1 ? color : j < stores.length ? '#c7ebe3' : '#e6def6', 5)
      c.text(x(j) + dx / 2, y + 29, count, 22, count > 1 ? WHITE : color, true, 'middle')
    }
  }
  c.text(90, 6952, 'Example     •     The browser pane uses useSessionBrowser, which calls the browser store. The pane itself has no direct browser.store import.', 23, MUTED)
}

function layers(c, graph, paths) {
  const groups = [
    ['Views', 'app/components/'], ['Scopes', 'app/composables/'], ['Stores', 'app/stores/'],
    ['Domain', 'app/lib/'], ['Helpers', 'app/utils/'], ['Contracts', 'app/gen/'],
    ['UI kit', 'modules/ui/'], ['RPC', 'modules/rpc/'], ['Platform', 'modules/platform/'],
    ['Locales', 'modules/locales/'], ['Pages', 'app/pages/'], ['Other', '']
  ]
  const groupOf = path => groups.findIndex(([, prefix]) => path.startsWith(prefix))
  const counts = groups.map(() => groups.map(() => 0))
  const consumers = new Map(paths.map(path => [path, 0]))
  for (const [source, edges] of graph) {
    for (const file of edges.keys()) {
      if (!graph.has(file)) continue
      counts[groupOf(source)][groupOf(file)]++
      consumers.set(file, consumers.get(file) + 1)
    }
  }
  c.section(7030, '07', 'Review the boundaries', 'All internal file edges, including types and lazy imports   •   counts describe coupling, not call frequency')
  c.panel(60, 7110, 2060, 863, 'Source layer   →   target layer', INK)
  const col = i => 483 + 134 * i
  for (const [i, [label]] of groups.entries()) {
    const y = 7298 + i * 49
    c.text(col(i), 7240, label, 22, BLUE, true, 'middle')
    if (i % 2 === 0) c.rect(80, y - 32, 2012, 47, TINT)
    c.text(90, y, label, 25, INK, true)
    c.text(376, y, paths.filter(p => groupOf(p) === i).length, 23, MUTED, false, 'end')
    for (const [j, count] of counts[i].entries()) {
      if (!count) continue
      if (count >= 50) c.rect(col(j) - 59, y - 32, 118, 44, i === j ? INK : BLUE, 5)
      c.text(col(j), y, count, 24, count >= 50 ? WHITE : MUTED, true, 'middle')
    }
  }
  c.text(376, 7240, 'Files', 22, MUTED, true, 'end')
  c.text(91, 7900, 'Each source–target pair counts once. A dark cell has at least 50 direct edges.', 23, MUTED)
  c.text(91, 7940, 'Other includes startup, plugins, themes, module registration and remaining app files.', 23, MUTED)
  c.panel(2180, 7110, 1360, 863, 'Most referenced files   /   direct consumers', INK)
  const ranked = paths.slice().sort((a, b) => consumers.get(b) - consumers.get(a)).slice(0, 14)
  ranked.forEach((file, i) => {
    const y = 7248 + i * 51
    const value = consumers.get(file)
    c.text(2207, y, file, 23, INK, true)
    c.rect(2970, y - 20, 419, 20, '#e5edf4', 4)
    c.rect(2970, y - 20, 419 * value / consumers.get(ranked[0]), 20, TEAL, 4)
    c.text(3505, y, value, 25, TEAL, true, 'end')
  })
  c.rect(0, 8020, 3600, 92, INK)
  c.text(60, 8078, 'HARNESS   /   UI', 27, WHITE, true)
  c.text(3540, 8078, 'Source paths relative to packages/ui     •     docs/ui/ARCHITECTURE.md     •     docs/ui/dependencies.html', 26, WHITE, false, 'end')
}

/**
 * Draw one review sheet with runtime handoffs and counts derived from the same graph as the tree.
 * @param graph Direct dependencies from collectDependencies.
 * @returns Standalone SVG document.
 */
export function renderMap(graph) {
  const c = canvas()
  const paths = [...graph.keys()].sort()
  const metrics = [
    [paths.length, 'SOURCE FILES'],
    [[...graph.values()].reduce((sum, deps) => sum + deps.size, 0), 'DIRECT EDGES'],
    [paths.filter(p => p.startsWith('app/components/')).length, 'FEATURE FILES'],
    [paths.filter(p => p.startsWith('app/composables/')).length, 'COMPOSABLE FILES'],
    [paths.filter(p => p.startsWith('app/gen/')).length, 'GENERATED FILES']
  ]
  c.rect(0, 0, 3600, 172, INK)
  c.rect(60, 40, 10, 92, '#63ddc5')
  c.text(104, 86, 'Harness UI   /   Architecture review', 58, WHITE, true)
  c.text(105, 134, 'Nuxt 4    •    Vue 3    •    Pinia    •    Connect RPC', 27, '#b9deea')
  metrics.forEach(([value, label], i) => {
    c.text(1660 + 408 * i, 84, value, 53, '#63ddc5', true, 'middle')
    c.text(1660 + 408 * i, 126, label, 22, WHITE, true, 'middle')
  })
  startup(c)
  channels(c)
  c.offset(1060)
  c.section(706, '03', 'Routes, panels and settings', 'Component paths omit app/components and .vue. Store names omit .store.ts.')
  routes(c, graph)
  panes(c, graph)
  settings(c, graph)
  const shift = interactions(c) - SEQUENCE_TOP
  c.offset(shift)
  sequence(c)
  matrix(c, graph, paths)
  layers(c, graph, paths)
  c.endOffset()
  c.endOffset()
  return c.finish(9172 + shift)
}
