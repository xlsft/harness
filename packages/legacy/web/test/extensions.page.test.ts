// @vitest-environment happy-dom
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VueWrapper } from '@vue/test-utils'
import { MockExtensionsApi, type MockScenario } from '~~/test/fixtures/extensions/extensions'
import { MockMcpApi } from '~~/test/fixtures/extensions/mcp'
import { MockPluginsApi } from '~~/test/fixtures/extensions/plugins'
import { MockTransport } from '~~/test/fixtures/transport'
import { mockSlashCatalog } from '~~/test/fixtures/session/slash'
import { loadComponents, mountExtensions, settle, stubNuxtGlobals } from './helpers/mountPage'

let wrapper: VueWrapper
let openSettings: ReturnType<typeof vi.fn>
let plugins: MockPluginsApi

async function open(query: Record<string, string>, scenario: MockScenario = 'default') {
  plugins = new MockPluginsApi()
  const mcp = new MockMcpApi()
  const disabled = new Set<string>()
  const extensions = new MockExtensionsApi(plugins, mcp, () => mockSlashCatalog(disabled), scenario)
  const transport = Object.assign(new MockTransport({ tick: 0 }), {
    extensions: () => extensions,
    plugins: () => plugins,
    mcp: () => mcp,
    listRecentFolders: async () => [{ path: '/work/repo' }],
    setSkillEnabled: async (name: string, on: boolean) => {
      if (on) disabled.delete(name)
      else disabled.add(name)
    }
  })
  openSettings = vi.fn()
  stubNuxtGlobals({ query, openSettings })
  wrapper = await mountExtensions(transport)
}

/** Everything on the page and in its sheets: the sheet is teleported in the browser and stubbed in place here. */
const text = () => wrapper.text()

async function click(label: string) {
  const el = wrapper.findAll('button,[role=menuitem],[role=menuitemradio],[role=tab]').find(b => (b.attributes('aria-label') ?? b.text()).trim().startsWith(label))
  if (!el) throw new Error(`no ${label} in: ${text()}`)
  await el.trigger('click')
  await settle()
}

// The first load transforms every component.
beforeAll(() => loadComponents(), 60_000)

beforeEach(() => {
  vi.stubGlobal('confirm', () => true)
  vi.stubGlobal('window', Object.assign(window, { confirm: () => true }))
})

afterEach(() => {
  wrapper?.unmount()
  vi.unstubAllGlobals()
})

describe('the row', () => {
  it('opens a single catalog with discovery and installed items', async () => {
    await open({})
    const row = wrapper.get('[data-extensions-toolbar]')
    expect(row.findAll('[role=tab]').map(t => t.text())).toEqual(['All', 'Apps', 'Skills', 'Kits', expect.stringMatching(/^Added [0-9]+$/)])
    expect(row.get('[aria-label="Search"]').exists()).toBe(true)
    expect(wrapper.get('[aria-label="Add custom"]').exists()).toBe(true)
    const grid = wrapper.get('[data-catalog]').text()
    expect(grid).toContain('Connect')
    expect(grid).toContain('Install')
    expect(grid).toContain('Manage')
  })

  it('keeps the query across kinds and opens setup from the unified results', async () => {
    await open({})
    const search = wrapper.get('input[aria-label="Search"]')
    await search.setValue('tickets')
    await new Promise(r => setTimeout(r, 300))
    await settle()
    await click('Apps')
    expect((search.element as HTMLInputElement).value).toBe('tickets')
    await click('Connect Example tickets')
    expect(wrapper.get('[data-option]').text()).toContain('EXAMPLE_TOKEN')
  })

  it('lists local skills when a public registry fails', async () => {
    await open({}, 'offline')
    expect(text()).toContain('can\'t be reached')
    await click('Added')
    await wrapper.get('input[aria-label="Search"]').setValue('standup')
    await settle()
    expect(wrapper.get('[data-catalog]').text()).toContain('standup')
    expect(wrapper.findAll('[data-extension-tile]')).toHaveLength(1)
  })

  it('shows the bundled source without a token prompt and respects policy', async () => {
    await open({}, 'first-run')
    expect(text()).not.toContain('skills.sh not configured')
    await click('Sources')
    expect(text()).toContain('built-in catalog')
    expect(text()).not.toContain('SKILLS_SH_TOKEN')
    wrapper.unmount()
    await open({}, 'restricted')
    expect(text()).toContain('Your administrator turned external skill search off')
  })

  it('Add offers each way in, and importing goes to Settings > Import', async () => {
    await open({})
    await click('Add custom')
    expect(text()).toContain('Create a skill')
    expect(text()).toContain('Install from a folder or URL')
    expect(text()).toContain('Add a connector')
    expect(text()).toContain('Add a marketplace')
    await click('Import from Claude Code')
    expect(openSettings).toHaveBeenCalledWith('import')
  })

  it('keeps source filters and connector management reachable from the catalog', async () => {
    await open({})
    await click('Added')
    await click('Manage apps')
    for (const label of ['Search', 'Filter']) expect(wrapper.find(`[aria-label="${label}"]`).exists()).toBe(true)
    expect(wrapper.find('table[aria-label="Connectors"]').exists()).toBe(true)
    expect(wrapper.get('[role=dialog]').text()).toContain('Manage apps')
    await click('Close')
    await click('Apps')
    expect(text()).not.toContain('Browse by source')
    expect(wrapper.find('[data-catalog]').exists()).toBe(true)
  })
})

describe('Yours: skills', () => {
  it('groups by source with counts, offers a folder, and shows no empty group', async () => {
    await open({ view: 'added' })
    await click('Manage skills')
    expect(wrapper.get('[data-project-row]').text()).toContain('Open folder')
    const groups = wrapper.findAll('[data-group]').map(g => g.attributes('data-group'))
    expect(groups).toEqual(['personal', 'external', 'plugin:format-tools@acme', 'organization'])
    expect(wrapper.get('[data-group="personal"]').text()).toContain('tidy-imports')
    expect(text()).not.toContain('None.')
    expect(text()).not.toContain('.claude')
  })

  it('search narrows, and a group left with nothing goes', async () => {
    await open({ view: 'added' })
    await click('Manage skills')
    await wrapper.get('input[aria-label="Search"]').setValue('standup')
    await settle()
    expect(wrapper.findAll('[data-group]').map(g => g.attributes('data-group'))).toEqual(['personal'])
    expect(wrapper.findAll('[data-extension-row]')).toHaveLength(1)
  })

  it('closes the previous machine editor when switching connections', async () => {
    await open({ view: 'added' })
    await click('Manage skills')
    await click('Add custom')
    await click('Create a skill')
    const selector = 'form[aria-label="Create a skill"]'
    await wrapper.get(selector).get('input').setValue('local-draft')
    useSessionStore().transport = markRaw(new MockTransport({ tick: 0 }))
    await settle()
    expect(wrapper.find(selector).exists()).toBe(false)
  })

  it('creates a skill from the Add menu', async () => {
    await open({ view: 'added' })
    await click('Manage skills')
    await click('Add custom')
    await click('Create a skill')
    const form = wrapper.get('form[aria-label="Create a skill"]')
    const inputs = form.findAll('input')
    await inputs[0]!.setValue('new-one')
    await inputs[1]!.setValue('Does a new thing')
    await form.trigger('submit')
    await settle()
    expect(wrapper.get('[data-group="personal"]').text()).toContain('new-one')
    expect(text()).toContain('.harness/skills')
  })

  it('a skill from search waits for approval, with its audit shown, and the approval takes what was shown', async () => {
    await open({ view: 'added' })
    await click('Manage skills')
    expect(wrapper.get('[data-group="external"]').text()).toContain('Needs approval')
    await click('sql-review')
    const approval = wrapper.get('[data-approval]')
    expect(approval.text()).toContain('warn')
    expect(approval.text()).toContain('Runs a shell command')
    await click('Approve on this device')
    expect(wrapper.get('[data-approval]').text()).toContain('Approved as it is now')
  })

  it('says what the administrator set, and offers no switch for it', async () => {
    await open({ view: 'added' }, 'restricted')
    await click('Manage skills')
    expect(text()).toContain('Your administrator limits which skills can run')
    const row = wrapper.get('[data-group="organization"]')
    expect(row.text()).toContain('Blocked by your administrator')
    await row.get('[aria-label^="Actions for"]').trigger('click')
    await settle()
    expect(row.text()).not.toContain('Turn on')
  })
})

describe('Yours: connectors', () => {
  it('is one table: type, manager as a badge, status', async () => {
    await open({ view: 'added' })
    await click('Manage apps')
    const rows = wrapper.findAll('[data-connector-row]').map(r => r.text())
    const find = (n: string) => rows.find(r => r.startsWith(n))!
    expect(find('files')).toContain('Local')
    expect(find('files')).toContain('Device')
    expect(find('tracker')).toContain('Account')
    expect(find('tracker')).toContain('Connected')
    expect(find('company')).toContain('Admin')
    expect(find('docs')).toContain('Needs sign-in')
    expect(find('style')).toContain('Needs approval')
  })

  it('folds one server from several plugins into one row', async () => {
    await open({ view: 'added' })
    await click('Manage apps')
    const tasks = wrapper.findAll('[data-connector-row]').filter(r => r.text().startsWith('tasks'))
    expect(tasks).toHaveLength(1)
    expect(tasks[0]!.text()).toContain('Provided by the Docs kit and Plan kit plugins')
    expect(tasks[0]!.text()).toContain('Plugin')
    expect(tasks[0]!.text()).toContain('Connects in sessions')
    await tasks[0]!.trigger('click')
    await settle()
    expect(wrapper.get('[data-providers]').text()).toContain('Open Docs kit')
    expect(wrapper.get('[data-providers]').text()).toContain('Open Plan kit')
  })

  it('filters by who manages it', async () => {
    await open({ view: 'added' })
    await click('Manage apps')
    await click('Filter')
    await click('Admin')
    const rows = wrapper.findAll('[data-connector-row]')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.text()).toContain('company')
  })
})

describe('Yours: plugins', () => {
  it('groups by source and lists marketplaces; the built-in one has no Remove', async () => {
    await open({ view: 'added' })
    await click('Manage kits')
    const groups = wrapper.findAll('[data-group]').map(g => g.attributes('data-group'))
    expect(groups).toEqual(['marketplace:acme', 'organization', 'marketplace:harness-catalog', 'marketplaces'])
    const markets = wrapper.get('[data-group="marketplaces"]')
    expect(markets.text()).toContain('Built in')
    await markets.findAll('[aria-label="Actions for harness-catalog"]')[0]!.trigger('click')
    await settle()
    expect(markets.text()).not.toContain('Remove')
  })

  it('approving shows what it holds and goes through its hash', async () => {
    await open({ view: 'added' })
    await click('Manage kits')
    const spy = vi.spyOn(plugins, 'setApproval')
    await click('Format tools')
    const contents = wrapper.get('[data-contents]')
    expect(contents.text()).toContain('format-tools:format')
    expect(contents.text()).toContain('PostToolUse')
    await click('Approve: let these run with my rights')
    expect(spy).toHaveBeenCalledWith('format-tools@acme', true, 'sha256:mock')
    expect(text()).toContain('Take back approval')
  })

  it('a plugin the organization distributes can\'t be removed', async () => {
    await open({ view: 'added' })
    await click('Manage kits')
    await click('Org standards')
    expect(text()).toContain('Set by your administrator')
    expect(wrapper.findAll('button').map(b => b.text())).not.toContain('Remove')
  })
})

describe('Discover', () => {
  it('opens legacy links in the unified grid without a featured banner', async () => {
    await open({ type: 'skills', view: 'discover' })
    expect(wrapper.find('[data-featured]').exists()).toBe(false)
    expect(wrapper.get('[data-catalog]').text()).toContain('starter:main')
    expect(wrapper.find('[aria-label="Install release-notes:main"]').exists()).toBe(true)
    await click('Filter')
    expect(text()).toContain('Getting started')
  })

  it('shows install counts and audits alongside bundled results on the first screen', async () => {
    await open({ type: 'skills', view: 'discover' })
    const cards = wrapper.findAll('[data-extension-tile]')
    expect(cards[0]!.text()).toContain('skills.sh')
    expect(cards[0]!.text()).toContain('18.2K installs')
    expect(cards[0]!.get('[title]').attributes('title')).toMatch(/18.200/)
    expect(text()).toContain('Audit: pass')
    expect(text()).toContain('Audit: warn')
    expect(text()).toContain('Audit: fail')
    const starter = cards.find(card => card.text().includes('starter:main'))!
    expect(starter.text()).not.toContain('installs')
    expect(starter.text()).not.toContain('Audit')
    expect(text()).not.toMatch(/verified|for you/i)
  })

  it('sorts the merged grid by installs by default and allows alphabetical order', async () => {
    await open({ type: 'skills' })
    const names = () => wrapper.findAll('[data-extension-tile]').map(card => card.get('button').text())
    expect(wrapper.get('[aria-label="Sort"]').text()).toBe('Popularity')
    expect(names().slice(0, 3)).toEqual(['pdf-tools', 'sql-review', 'fetch-all'])
    await click('Sort')
    await click('Name')
    expect(names()).toEqual([...names()].sort((a, b) => a.localeCompare(b)))
  })

  it('finds snapshot skills in the same search as local skills', async () => {
    await open({})
    await wrapper.get('input[aria-label="Search"]').setValue('pdf-tools')
    await new Promise(r => setTimeout(r, 300))
    await settle()
    expect(wrapper.get('[data-catalog]').text()).toContain('18.2K installs')
    expect(wrapper.get('[aria-label="Install pdf-tools"]').exists()).toBe(true)
  })

  it('no categories for connectors, and search reaches across sections', async () => {
    await open({ type: 'connectors', view: 'discover' })
    expect(wrapper.find('[data-section="categories"]').exists()).toBe(false)
    await wrapper.get('input[aria-label="Search"]').setValue('tickets')
    await new Promise(r => setTimeout(r, 300))
    await settle()
    expect(wrapper.find('[data-featured]').exists()).toBe(false)
    const cards = wrapper.findAll('[data-extension-tile]')
    expect(cards).toHaveLength(1)
    expect(cards[0]!.text()).toContain('Example tickets')
  })

  it('filters the unified grid by category and source', async () => {
    await open({ type: 'plugins', view: 'discover' })
    await click('Filter')
    await click('acme')
    expect(wrapper.findAll('[aria-label^="Install "]').length).toBeGreaterThan(0)
    expect(text()).not.toContain('starter')
    if (!text().includes('Releases')) await click('Filter')
    await click('Releases')
    expect(wrapper.findAll('[data-extension-tile]')).toHaveLength(1)
    expect(text()).toContain('release-notes')
  })

  it('installing a plugin goes to its approval: nothing runs yet', async () => {
    await open({ type: 'plugins', view: 'discover' })
    await click('Install release-notes')
    expect(text()).toContain('Nothing of it runs until you approve it')
    expect(text()).toContain('Approve')
    const st = await plugins.list()
    expect(st.plugins.find(p => p.id === 'release-notes@acme')?.approved).toBe(false)
  })

  it('a connector opens what it would run before anything is added', async () => {
    await open({ type: 'connectors', view: 'discover' })
    await click('Show more')
    await click('Connect Example tickets')
    const option = wrapper.get('[data-option]')
    expect(option.text()).toContain('npx -y @example/tickets@1.2.0')
    expect(option.text()).toContain('Needs EXAMPLE_TOKEN')
    await click('Set up')
    const form = wrapper.get('form[aria-label="Add an MCP server"]')
    expect((form.find('input').element as HTMLInputElement).value).toBe('tickets')
  })

  it('storing from search pins the hash that was shown, and it then waits for approval', async () => {
    await open({ type: 'skills', view: 'discover' })
    await click('Install pdf-tools')
    expect(wrapper.get('[data-audits]').text()).toContain('pass')
    expect(text()).toContain('Would pin')
    expect(text()).toContain('MIT')
    await click('Store, pinned to this hash')
    expect(wrapper.get('[data-approval]').text()).toContain('doesn\'t load until you approve')
  })

  it('an unaudited skill says that isn\'t a pass', async () => {
    await open({ type: 'skills', view: 'discover' })
    await click('Install unaudited')
    expect(wrapper.get('[data-audits]').text()).toContain('That isn\'t a pass')
  })

  it('works offline on what it has, and says so', async () => {
    await open({ type: 'connectors', view: 'discover' }, 'offline')
    expect(text()).toContain('can\'t be reached')
    expect(text()).toContain('Linear')
    expect(text()).not.toContain('Example tickets')
  })

  it('what policy refuses can\'t be added, and external search hides', async () => {
    await open({ type: 'connectors', view: 'discover' }, 'restricted')
    expect((wrapper.get('[aria-label="Connect Linear"]').element as HTMLButtonElement).disabled).toBe(true)
    wrapper.unmount()
    await open({ type: 'skills', view: 'discover' }, 'restricted')
    expect(text()).toContain('Your administrator turned external skill search off')
    expect(text()).not.toContain('pdf-tools')
  })

  it('a first run shows the built-in catalog in a centered dialog on click', async () => {
    await open({ type: 'plugins' }, 'first-run')
    await click('starter')
    expect(wrapper.get('[role=dialog]').element.tagName).toBe('DIV')
    expect(wrapper.get('[role=dialog]').text()).toContain('starter')
    expect(wrapper.find('aside[role=dialog]').exists()).toBe(false)
  })
})
