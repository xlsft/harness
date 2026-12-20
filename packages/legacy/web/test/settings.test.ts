import { describe, expect, it } from 'vitest'
import { createSettings } from '~/lib/settings'

describe('settings navigation', () => {
  it('restricts the web console to supported sections and checks server permissions', () => {
    const catalog = createSettings()
    const web = catalog.allowed({ serverOnly: true, can: () => true })
    expect(web.map(item => item.key)).toEqual([
      'appearance', 'account', 'usage', 'models', 'sessions', 'classifiers', 'styles', 'memory', 'search', 'images', 'speech', 'tts',
      'codehosts', 'trackers', 'knowledge', 'chat-apps', 'cloud',
      'users', 'roles', 'policy', 'audit', 'sso', 'ldap', 'provisioning', 'about'
    ])
    const limited = catalog.allowed({ serverOnly: true, can: permission => permission === 'roles.read' })
    expect(limited.map(item => item.key)).toEqual([
      'appearance', 'account', 'usage', 'models', 'sessions', 'classifiers', 'styles', 'memory', 'search', 'images', 'speech', 'tts',
      'codehosts', 'trackers', 'knowledge', 'cloud', 'roles', 'about'
    ])
  })

  it('keeps permissions independent of the navigation group', () => {
    const catalog = createSettings()
    const entries = catalog.allowed({ can: () => true })
    expect(entries.map(item => item.group).filter((group, index) => group !== entries[index - 1]?.group)).toEqual([
      'general', 'agent', 'integrations', 'advanced', 'server', 'product'
    ])
    expect(entries.map(item => item.key)).toEqual([
      'appearance', 'account', 'usage',
      'models', 'sessions', 'classifiers', 'styles', 'memory', 'search', 'images', 'speech', 'tts', 'computer',
      'codehosts', 'trackers', 'knowledge', 'chat-apps', 'cloud', 'ssh',
      'sandbox', 'hooks', 'import',
      'users', 'roles', 'policy', 'audit', 'sso', 'ldap', 'provisioning',
      'about'
    ])
    expect(entries.filter(item => ['chat', 'remote'].includes(item.key))).toEqual([])
    expect(catalog.allowed({ can: () => false }).filter(item => ['users', 'server'].includes(item.key))).toEqual([])
  })

  it('keeps active managed rules visible without granting access to other admin screens', () => {
    const catalog = createSettings()
    const entries = catalog.allowed({ can: () => false, managed: true })
    expect(entries.filter(item => item.group === 'server').map(item => item.key)).toEqual(['policy'])
  })

  it('searches only accessible sections and preserves their order', () => {
    const catalog = createSettings()
    const entries = catalog.allowed({ can: () => false })
    expect(catalog.search(entries, '  THEME ').map(item => item.key)).toEqual(['appearance'])
    expect(catalog.search(entries, 'speech').map(item => item.key)).toEqual(['speech', 'tts'])
    expect(catalog.search(entries, 'macOS').map(item => item.key)).toContain('tts')
    expect(catalog.search(entries, 'SCIM')).toEqual([])
    expect(catalog.search(entries, ' ')).toBe(entries)
  })
})
