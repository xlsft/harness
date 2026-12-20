import { describe, expect, it } from 'vitest'
import { createSettings } from '~/lib/settings'

describe('settings navigation', () => {
  it('restricts the web console to supported sections and checks server permissions', () => {
    const catalog = createSettings()
    const web = catalog.allowed({ serverOnly: true, can: () => true })
    expect(web.map(item => item.key)).toEqual([
      'account', 'usage', 'users', 'appearance', 'styles', 'chat-apps', 'hosts', 'models', 'images', 'roles',
      'ldap', 'sso', 'provisioning', 'audit', 'policy'
    ])
    const limited = catalog.allowed({ serverOnly: true, can: permission => permission === 'roles.read' })
    expect(limited.map(item => item.key)).toEqual(['account', 'usage', 'appearance', 'styles', 'hosts', 'models', 'images', 'roles'])
  })

  it('keeps permissions independent of the navigation group', () => {
    const catalog = createSettings()
    const entries = catalog.allowed({ can: () => true })
    expect(entries.filter(item => item.group === 'you').map(item => item.key)).toEqual(['account', 'usage', 'users'])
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
