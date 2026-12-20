import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveDownloads, resolvePlatform } from '../app/utils/client.ts'

test('Mac CPU hints take precedence over the legacy Intel user agent', () => {
  const mac = 'Macintosh; Intel Mac OS X 10_15_7'
  assert.equal(resolvePlatform(mac, 0, 'arm'), 'ARM64')
  assert.equal(resolvePlatform(mac, 0, 'x86'), 'Intel')
  assert.equal(resolvePlatform(mac, 0), 'ARM64')
  assert.equal(resolvePlatform(mac, 5), 'iOS')
})

test('unsupported platforms are recognized before selecting an installer', () => {
  assert.equal(resolvePlatform('Windows NT 10.0', 0), 'Windows')
  assert.equal(resolvePlatform('X11; Linux x86_64', 0), 'Linux')
  assert.equal(resolvePlatform('Linux; Android', 5), 'Android')
  assert.equal(resolvePlatform('iPhone; CPU iPhone OS like Mac OS X', 5), 'iOS')
})

test('the latest release supplies distinct Mac disk images and skips unrelated files', () => {
  const root = 'https://github.com/xlsft/harness/releases/download/v2.0.0/'
  const assets = ['arm64.dmg', 'amd64.dmg', 'arm64.pkg', 'arm64.app.tar.gz', 'amd64.dmg.sig'].map(suffix => {
    const name = `harness_2.0.0_darwin_${suffix}`
    return { name, browser_download_url: root + name }
  })
  assert.deepEqual(resolveDownloads(assets), {
    ARM64: root + 'harness_2.0.0_darwin_arm64.dmg',
    Intel: root + 'harness_2.0.0_darwin_amd64.dmg'
  })
  assert.deepEqual(resolveDownloads([{ ...assets[0], browser_download_url: 'https://example.org/file.dmg' }]), {})
})
