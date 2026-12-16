import { describe, expect, it } from 'vitest'
import { UserSource } from '~/gen/harness/auth/v1/auth_pb'
import { MockAccountApi } from '~~/test/fixtures/settings/account'

describe('MockAccountApi', () => {
  it('updates the profile and follows the server rules', async () => {
    const a = new MockAccountApi()
    expect((await a.update({ name: ' Ada ', image: 'data:image/png;base64,AAAA' }))).toMatchObject({ name: 'Ada', image: 'data:image/png;base64,AAAA' })
    expect((await a.update({ image: '' })).image).toBe('')
    await expect(a.update({ image: 'https://example.com/a.png' })).rejects.toThrow()
    await expect(a.changePassword('wrong', 'new-password-1')).rejects.toThrow(/incorrect/)
    await a.changePassword('password-123', 'new-password-1', true)
    expect((await a.devices()).map(d => d.current)).toEqual([true])
    await expect(a.revokeDevice('dev_this')).rejects.toThrow()

    const ldap = new MockAccountApi(UserSource.LDAP)
    await expect(ldap.update({ name: 'Other' })).rejects.toThrow(/directory/)
    await expect(ldap.changePassword('password-123', 'new-password-1')).rejects.toThrow(/LDAP/)
  })
})
