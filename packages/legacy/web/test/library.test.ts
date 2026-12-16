import { createRouterTransport } from '@connectrpc/connect'
import { LibraryService } from '~/gen/harness/agent/v1/library_pb'
import { ConnectLibraryApi } from '~/lib/library/connect'
import { describe, expect, it } from 'vitest'
import { MockLibraryApi } from '~~/test/fixtures/workspace/library'
import { ArtifactFilter, ArtifactKind, ArtifactVisibility, errorText, ExportFormat, formatSize, Scope, scopeLabel, timeAgo } from '~/lib/library/types'
import { artifactHost, isolatedArtifactBase } from '~/lib/library/artifactUrl'
import { MockTransport } from '~~/test/fixtures/transport'
import type { ToolItem } from '~/lib/session/types'
import { toolIcon, toolTarget } from '~/utils/tools'

const tool = (o: Partial<ToolItem>) => ({ id: 't', name: 'Bash', input: {}, status: 'ok', summary: '', resultSummary: '', durationMs: 0, startedAt: 0, ...o }) as ToolItem

describe('artifacts', () => {
  it('filters between what is yours and what others shared', async () => {
    const api = new MockLibraryApi()
    const mine = await api.listArtifacts({ filter: ArtifactFilter.MINE })
    const shared = await api.listArtifacts({ filter: ArtifactFilter.SHARED })
    expect(mine.every(a => a.mine)).toBe(true)
    expect(shared.every(a => !a.mine && a.ownerName)).toBe(true)
    expect((await api.listArtifacts({ filter: ArtifactFilter.ALL })).length).toBe(mine.length + shared.length)
    expect((await api.listArtifacts({ filter: ArtifactFilter.ALL, query: 'MIGRATION' })).map(a => a.title)).toEqual(['Migration notes'])
  })

  it('starts private, shares and can be taken back, by the owner only', async () => {
    const api = new MockLibraryApi()
    const [a] = await api.listArtifacts({ filter: ArtifactFilter.MINE })
    expect(a!.visibility).toBe(ArtifactVisibility.PRIVATE)
    expect((await api.setArtifactAccess(a!.id, ArtifactVisibility.SHARED)).visibility).toBe(ArtifactVisibility.SHARED)
    expect((await api.setArtifactAccess(a!.id, ArtifactVisibility.PRIVATE)).visibility).toBe(ArtifactVisibility.PRIVATE)
    const [other] = await api.listArtifacts({ filter: ArtifactFilter.SHARED })
    await expect(api.setArtifactAccess(other!.id, ArtifactVisibility.PRIVATE)).rejects.toThrow(/owner/)
  })

  it('indexes only a public artifact', async () => {
    const api = new MockLibraryApi()
    const [a] = await api.listArtifacts({ filter: ArtifactFilter.MINE })
    expect((await api.setArtifactAccess(a!.id, ArtifactVisibility.PRIVATE, true)).indexable).toBe(false)
    expect((await api.setArtifactAccess(a!.id, ArtifactVisibility.PUBLIC, true)).indexable).toBe(true)
    expect((await api.setArtifactAccess(a!.id, ArtifactVisibility.SHARED)).indexable).toBe(false)
  })

  it('keeps thumbnails and sandboxed frames on the reachable client address', async () => {
    const transport = createRouterTransport((router) => {
      router.service(LibraryService, {
        createArtifactTicket: () => ({ available: true, ticket: 'read' })
      })
    })
    const api = new ConnectLibraryApi(transport, 'http://127.0.0.1:8790/client/')
    const path = 'http://127.0.0.1:8790/client/artifacts/art_page?ticket=read'
    expect(await api.artifactUrl('art_page', { thumbnail: true })).toBe(path + '&thumbnail=1')
    expect(await api.artifactUrl('art_page', { version: 0 })).toBe(path)
    expect(new URL(await api.artifactUrl('art_page')).hostname).toBe(artifactHost('art_page') + '.localhost')
  })

  it('gives each page an origin of its own on this machine', () => {
    const base = isolatedArtifactBase('http://127.0.0.1:8790', 'art_page')
    expect(base.hostname).toMatch(/^art-page-[a-z0-9]+\.localhost$/)
    expect(base.port).toBe('8790')
    expect(isolatedArtifactBase('http://localhost:8790', 'art_page').hostname).toBe(base.hostname)
    // Deterministic, and different artifacts never share a host (their IndexedDB is per origin).
    expect(isolatedArtifactBase('http://localhost:8790', 'art_page').hostname).toBe(base.hostname)
    expect(artifactHost('art_a')).not.toBe(artifactHost('art_b'))
    // A client elsewhere, or a public share link, stays where it is: the browser cannot resolve a subdomain there.
    expect(isolatedArtifactBase('https://client.example', 'art_page').host).toBe('client.example')
    expect(isolatedArtifactBase('https://harness.example', 'art_page').host).toBe('harness.example')
  })

  it('gives text inline and the rest an address', async () => {
    const api = new MockLibraryApi()
    expect((await api.getArtifact('art_notes')).text).toContain('Migration notes')
    const page = await api.getArtifact('art_report')
    expect(page.artifact?.kind).toBe(ArtifactKind.PAGE)
    expect(page.text).toBe('')
    expect(await api.artifactUrl('art_report')).toMatch(/^data:text\/html/)
    await api.deleteArtifact('art_report')
    await expect(api.getArtifact('art_report')).rejects.toThrow(/no such/)
  })
})

describe('Knowledge', () => {
  it('searches and edits documents', async () => {
    const api = new MockLibraryApi()
    const { hits } = await api.searchKnowledge('gateway')
    expect(hits[0]?.title).toBe('Deployment runbook')
    expect(hits[0]?.source?.id).toBe('internal:org')
    expect(scopeLabel(hits[0]!.scope)).toBe('Everyone')
    const d = await api.createDocument({ scope: Scope.USER, title: ' Mine ', content: 'hello there', sourceName: 'a.txt' })
    expect(d.title).toBe('Mine')
    expect(scopeLabel(d.scope)).toBe('Only you')
    expect((await api.getDocument(d.id)).content).toBe('hello there')
    expect((await api.updateDocument(d.id, { content: 'changed' })).size).toBe(7n)
    expect((await api.listDocuments({ scope: Scope.ORG })).map(x => x.id)).toEqual(['kb_runbook'])
    await api.deleteDocument(d.id)
    await expect(api.createDocument({ scope: Scope.USER, title: '', content: 'x' })).rejects.toThrow(/title/)
  })
})

describe('Knowledge sources', () => {
  it('lists every source, browses a provider tree and reads it live', async () => {
    const api = new MockLibraryApi()
    const sources = await api.listSources()
    expect(sources.map(s => s.ref?.id)).toEqual(['internal:org', 'internal:user', 'tc_company'])
    const top = await api.browseSource('tc_company')
    expect(top.documents[0]?.hasChildren).toBe(true)
    expect((await api.browseSource('tc_company', 'HELP-A-1')).documents[0]?.title).toBe('On call')
    expect((await api.readDocument(top.documents[0]!.id)).content).toContain('live')
    expect((await api.browseSource('internal:user')).documents.every(d => d.scope === Scope.USER)).toBe(true)
  })
})

describe('memory', () => {
  it('keeps notes per project and rebuilds what the screen shows', async () => {
    const api = new MockLibraryApi()
    const [p] = await api.listMemory('/some/folder')
    expect(p!.current).toBe(true)
    const saved = await api.saveMemory(p!.projectKey, 'style', '---\nname: Style\ndescription: Keep it short\ntype: user\n---\n\nShort.\n')
    expect(saved.files.map(f => f.name)).toContain('style.md')
    expect(saved.index).toContain('Keep it short')
    await expect(api.saveMemory(p!.projectKey, '../up', 'x')).rejects.toThrow(/lowercase/)
    expect((await api.deleteMemory(p!.projectKey, 'style.md')).index).not.toContain('Keep it short')
  })

  it('has a switch in the preferences', async () => {
    const t = new MockTransport()
    expect((await t.getUserPreferences()).autoMemoryEnabled).toBe(true)
    expect((await t.updateUserPreferences({ autoMemoryEnabled: false })).autoMemoryEnabled).toBe(false)
    expect((await t.getUserPreferences()).autoMemoryEnabled).toBe(false)
  })
})

describe('export and search', () => {
  it('names the file by its format', async () => {
    const api = new MockLibraryApi()
    const md = await api.exportSession('s1', ExportFormat.MARKDOWN)
    expect(md.name).toMatch(/\.md$/)
    expect(new TextDecoder().decode(md.content)).toContain('## User')
    expect((await api.exportSession('s1', ExportFormat.JSONL)).mediaType).toBe('application/x-ndjson')
  })

  it('finds transcripts with a snippet', async () => {
    const api = new MockLibraryApi()
    expect(await api.searchTranscripts('  ')).toEqual([])
    expect((await api.searchTranscripts('kerberos'))[0]?.snippet).toContain('kerberos')
  })
})

describe('formatting', () => {
  it('reads sizes and ages', () => {
    expect(formatSize(12)).toBe('12 B')
    expect(formatSize(2048n)).toBe('2.0 KB')
    expect(formatSize(3 << 20)).toBe('3.0 MB')
    const now = Date.parse('2026-06-10T12:00:00Z')
    expect(timeAgo('2026-06-10T11:59:50Z', now)).toBe('just now')
    expect(timeAgo('2026-06-10T11:58:00Z', now)).toBe('2 min ago')
    expect(timeAgo('2026-06-09T11:00:00Z', now)).toBe('yesterday')
    expect(timeAgo('2026-06-05T11:00:00Z', now)).toBe('5 days ago')
    expect(timeAgo('nonsense', now)).toBe('')
    expect(errorText(new Error('[not_found] gone'))).toBe('gone')
  })

  it('names the library tools in the transcript', () => {
    expect(toolTarget(tool({ name: 'Memory', input: { command: 'write', name: 'style' } }))).toBe('write style')
    expect(toolTarget(tool({ name: 'KnowledgeSearch', input: { query: 'deploy' } }))).toBe('"deploy"')
    expect(toolTarget(tool({ name: 'ArtifactPublish', input: { title: 'Report' } }))).toBe('Report')
    expect(toolTarget(tool({ name: 'Issues', input: { operation: 'create', title: 'Do it' } }))).toBe('create Do it')
    expect(toolTarget(tool({ name: 'NotebookRun', input: { notebook_path: '/a.ipynb' } }))).toBe('/a.ipynb')
    expect(toolIcon(tool({ name: 'Issues' }))).toBe('tasks')
  })
})
