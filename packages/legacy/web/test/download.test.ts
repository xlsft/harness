// @vitest-environment happy-dom
// XH-31: downloads ask where to save first on the desktop; cancel writes nothing, success offers to reveal the file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadCsv } from '~~/modules/platform/download'
import { saveFile } from '~/lib/download'

const desktop = { value: false }
const dialog = { path: null as string | null }
const written: { path: string, bytes: number[] }[] = []
const revealed: string[] = []

vi.mock('~~/modules/platform/desktop', () => ({
  isDesktop: () => desktop.value,
  saveFileDialog: async () => dialog.path,
  writeDownload: async (path: string, bytes: Uint8Array) => {
    written.push({ path, bytes: Array.from(bytes) })
  },
  revealInFolder: async (path: string) => {
    revealed.push(path)
  }
}))

const toast = { add: vi.fn() }
const bytes = new TextEncoder().encode('hello file')
const load = vi.fn(async () => bytes)

let clicked: { download: string, href: string }[]
let revoked: string[]

beforeEach(() => {
  desktop.value = false
  dialog.path = null
  written.length = 0
  revealed.length = 0
  clicked = []
  revoked = []
  toast.add.mockClear()
  load.mockClear()
  vi.stubGlobal('URL', {
    ...URL,
    createObjectURL: () => `blob:mock-${clicked.length}`,
    revokeObjectURL: (u: string) => {
      revoked.push(u)
    }
  })
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'a') return document.createElementNS('http://www.w3.org/1999/xhtml', tag)
    const a = document.createElementNS('http://www.w3.org/1999/xhtml', 'a') as HTMLAnchorElement
    a.click = () => clicked.push({ download: a.download, href: a.href })
    return a
  }) as typeof document.createElement)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('saving a download', () => {
  it('on the web keeps the browser download and loads the bytes', async () => {
    vi.useFakeTimers()
    expect(await saveFile('report.html', load, toast)).toBe(true)
    expect(load).toHaveBeenCalledOnce()
    expect(clicked).toEqual([{ download: 'report.html', href: 'blob:mock-0' }])
    vi.advanceTimersByTime(1000)
    expect(revoked).toEqual(['blob:mock-0'])
  })

  it('keeps each CSV URL valid through the click and releases it independently', () => {
    vi.useFakeTimers()
    const blob = vi.spyOn(URL, 'createObjectURL')
    downloadCsv('audit.csv', bytes)
    expect(blob).toHaveBeenCalledWith(expect.objectContaining({ type: 'text/csv;charset=utf-8' }))
    expect(clicked).toEqual([{ download: 'audit.csv', href: 'blob:mock-0' }])
    vi.advanceTimersByTime(500)
    downloadCsv('usage.csv', bytes)
    expect(revoked).toEqual([])
    vi.advanceTimersByTime(500)
    expect(revoked).toEqual(['blob:mock-0'])
    vi.advanceTimersByTime(500)
    expect(revoked).toEqual(['blob:mock-0', 'blob:mock-1'])
  })

  it('on the desktop asks where to save before loading anything', async () => {
    desktop.value = true
    dialog.path = '/Users/me/report.html'
    expect(await saveFile('report.html', load, toast)).toBe(true)
    expect(written).toEqual([{ path: '/Users/me/report.html', bytes: Array.from(bytes) }])
    expect(toast.add).toHaveBeenCalledOnce()
    const t = toast.add.mock.calls[0]![0]
    expect(t.actions).toHaveLength(1)
    t.actions[0].onClick()
    await Promise.resolve()
    expect(revealed).toEqual(['/Users/me/report.html'])
  })

  it('cancelled dialog writes nothing and never loads the bytes', async () => {
    desktop.value = true
    dialog.path = null
    expect(await saveFile('report.html', load, toast)).toBe(false)
    expect(load).not.toHaveBeenCalled()
    expect(written).toEqual([])
    expect(toast.add).not.toHaveBeenCalled()
  })

  it('a second click while a save runs does nothing', async () => {
    desktop.value = true
    dialog.path = '/Users/me/report.html'
    let release!: (b: Uint8Array) => void
    const slow = vi.fn(() => new Promise<Uint8Array>((r) => {
      release = r
    }))
    const first = saveFile('report.html', slow, toast)
    expect(await saveFile('report.html', load, toast)).toBe(false)
    expect(load).not.toHaveBeenCalled()
    release(bytes)
    expect(await first).toBe(true)
    // …and the lock is gone once it finished.
    expect(await saveFile('report.html', load, toast)).toBe(true)
  })
})
