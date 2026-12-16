// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { shallowRef } from 'vue'
import { afterEach, expect, it } from 'vitest'
import Facts from '~/components/extensions/Facts.vue'
import { useExtensionFacts, type DetailTarget } from '~/composables/extensions/useExtensionFacts'
import { DiscoverItemSchema, ExtensionConnectorSchema, ExtensionMarketplaceSchema, ExtensionSkillSchema, GetExternalSkillResponseSchema } from '~/gen/harness/agent/v1/extensions_pb'
import type { GetExternalSkillResponse } from '~/lib/extensions/types'
import { MockPluginsApi } from '~~/test/fixtures/extensions/plugins'

enableAutoUnmount(afterEach)

function render(target: DetailTarget) {
  const groups = useExtensionFacts(() => target, () => null).value
  return mount(Facts, {
    props: { groups },
    global: { stubs: { AppExternalLink: { template: '<a><slot /></a>' } } }
  })
}

it('separates stored skill hashes from active command metadata without repeating the path', () => {
  const row = create(ExtensionSkillSchema, {
    external: { id: 'catalog/tool', pinnedHash: 'approved', contentHash: 'current', folder: '/tool', files: ['SKILL.md'] },
    command: { source: 'personal', path: '/tool/SKILL.md', argumentHint: 'file', skippedFields: ['extra'] }
  })
  const wrapper = render({ kind: 'skill', row })
  const [stored, command] = wrapper.findAll('dl')
  expect(stored!.findAll('dd').map(item => item.text())).toEqual(['skills.sh · catalog/tool', 'approved', 'current', '/tool', 'SKILL.md'])
  expect(command!.findAll('dt').map(item => item.text())).toEqual(['Source', 'What it may do', 'Arguments', 'Ignored'])
  expect(command!.get('.text-muted:last-child').text()).toBe('extra')
})

it('keeps a plugin’s exact version, commit, hash and homepage', async () => {
  const plugin = (await new MockPluginsApi().list()).plugins[0]!
  const homepage = 'https://example.org/format'
  const row = { plugin: { ...plugin, pinned: true }, publisher: 'Acme', homepage, license: 'MIT', folder: '', category: '', tags: [] }
  const wrapper = render({ kind: 'plugin', row })
  expect(wrapper.text()).toContain('1.2.0, pinned')
  expect(wrapper.text()).toContain('commit a1b2c3d4e5f6, sha256:mock')
  expect(wrapper.get('a').attributes('href')).toBe(homepage)
})

it('uses the reported install count and license after inspecting a listing', () => {
  const item = create(DiscoverItemSchema, { sourceLabel: 'example', externalId: 'a/b', installs: 15n, license: 'catalog' })
  const external = shallowRef<GetExternalSkillResponse | null>(null)
  const groups = useExtensionFacts(() => ({ kind: 'discover', item }), () => external.value)
  expect(groups.value[0]!.map(row => row.label)).toEqual(['Source', 'Installs', 'License'])
  external.value = create(GetExternalSkillResponseSchema, { installs: 0n, license: 'MIT', hash: 'inspected' })
  expect(groups.value[0]).toEqual([
    { label: 'Source', value: 'example: a/b' },
    { label: 'License', value: 'MIT' },
    { label: 'Would pin', value: 'inspected' }
  ])
})

it.each([true, false])('preserves connector badges and the literal endpoint for remote=%s', (remote) => {
  const row = create(ExtensionConnectorSchema, { remote, transport: 'test', badges: ['one', 'two'], endpoint: 'endpoint' })
  const wrapper = render({ kind: 'connector', row })
  expect(wrapper.findAll('dt').map(item => item.text())).toEqual(['Type', remote ? 'URL' : 'Runs'])
  expect(wrapper.text()).toContain('(test) · one, two')
  expect(wrapper.get('code').text()).toBe(row.endpoint)
})

it('distinguishes a built-in marketplace from a local source', () => {
  const market = create(ExtensionMarketplaceSchema, { builtin: true, source: '/private', pluginCount: 3, installedCount: 1 })
  const wrapper = render({ kind: 'marketplace', market })
  expect(wrapper.findAll('dd').map(item => item.text())).toEqual(['Ships with this client', '3, 1 installed'])
})
