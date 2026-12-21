import { createReleaseHistory } from './fixtures/releases'
import { describe, expect, it } from 'vitest'
import { isDevVersion, isNewer, latestReleaseTag, releaseNotes, serverUpgradeCommands, upgradeNotes } from '~/lib/releases'

describe('release versions', () => {
  it('order by semver, a pre-release before its final version', () => {
    expect(isNewer('v0.2.0', '0.1.0')).toBe(true)
    expect(isNewer('v0.1.0', '0.1.0')).toBe(false)
    expect(isNewer('v0.1.0', '0.2.0')).toBe(false)
    expect(isNewer('v0.10.0', '0.9.0')).toBe(true)
    expect(isNewer('v0.2.0', '0.2.0-rc.1')).toBe(true)
    expect(isNewer('v0.2.0-rc.1', '0.2.0')).toBe(false)
    expect(isNewer('v0.2.0-rc.10', '0.2.0-rc.9')).toBe(true)
  })

  it('compare nothing that is not a version', () => {
    expect(isNewer('nonsense', '0.1.0')).toBe(false)
    expect(isNewer('v0.1.0', '')).toBe(false)
  })

  it('know a development build', () => {
    expect(isDevVersion('0.0.0-dev')).toBe(true)
    expect(isDevVersion('0.1.0')).toBe(false)
  })
})

describe('latest release', () => {
  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch

  it('reads the tag', async () => {
    await expect(latestReleaseTag(answer(200, { tag_name: 'v0.2.0' }))).resolves.toBe('v0.2.0')
  })

  it('fails on anything else', async () => {
    await expect(latestReleaseTag(answer(404, {}))).rejects.toThrow('404')
    await expect(latestReleaseTag(answer(200, { tag_name: 'nightly' }))).rejects.toThrow('without a version')
  })
})

describe('release description', () => {
  it('reads the body GitHub shows for that tag, with or without the v', async () => {
    let asked = ''
    const fetcher = (async (url: string | URL | Request) => {
      asked = String(url)
      return new Response(JSON.stringify({ body: '\n## What changed\n\n- Faster starts\n' }), { status: 200 })
    }) as typeof fetch
    await expect(releaseNotes('0.2.0', fetcher)).resolves.toBe('## What changed\n\n- Faster starts')
    expect(asked).toBe('https://api.github.com/repos/xlsft/harness/releases/tags/v0.2.0')
    await expect(releaseNotes('v0.2.0', fetcher)).resolves.toBe('## What changed\n\n- Faster starts')
  })

  it('an empty description is empty, a failed lookup is an error', async () => {
    const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch
    await expect(releaseNotes('v0.2.0', answer(200, { body: null }))).resolves.toBe('')
    await expect(releaseNotes('v0.2.0', answer(404, {}))).rejects.toThrow('404')
  })
})

describe('server upgrade commands', () => {
  it('name the image version without the v, and never update by themselves', () => {
    const commands = serverUpgradeCommands('v0.2.0')
    expect(commands).toContain('docker pull ghcr.io/xlsft/harness:0.2.0')
    expect(commands).toContain('docker stop harness')
    expect(commands).toContain('pg_dump')
  })
})

describe('desktop upgrade notes', () => {
  it('combines all intervening releases across pages and respects the offered version', async () => {
    const notes = await upgradeNotes('v1.0.1', '1.0.10', 'Fallback', createReleaseHistory())
    expect(notes).toBe('# v1.0.10\n\n- Latest\n\n# v1.0.3\n\n- Third\n\n# v1.0.2\n\n- Second')
  })

  it('keeps the offered notes when the target has no public description', async () => {
    const notes = await upgradeNotes('1.0.2', 'v1.0.4', '- Mirror', createReleaseHistory())
    expect(notes).toBe('# v1.0.4\n\n- Mirror\n\n# v1.0.3\n\n- Third')
  })
})
