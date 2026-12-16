import { User_Role, UserSource, type Device, type User } from '~/gen/harness/auth/v1/auth_pb'
import type { AccountDevice, AccountProfile } from './types'

/**
 * @param u The user returned by the account service, if present.
 * @returns Profile fields including the avatar reference and account permissions.
 */
export function profileView(u: User | undefined): AccountProfile {
  return {
    id: u?.id ?? '',
    username: u?.username ?? '',
    email: u?.email ?? '',
    name: u?.name ?? '',
    image: u?.image ?? '',
    imageObject: u?.imageObject ? { sha256: u.imageObject.sha256, size: Number(u.imageObject.size), mediaType: u.imageObject.mediaType } : undefined,
    role: u?.role === User_Role.ADMIN ? 'admin' : u?.role === User_Role.AUDITOR ? 'auditor' : u?.role === User_Role.BILLING ? 'billing' : 'user',
    source: u?.source === UserSource.LDAP ? 'ldap' : u?.source === UserSource.SSO ? 'sso' : u?.source === UserSource.SCIM ? 'scim' : 'local',
    createdAt: u?.createdAt ?? '',
    lastSignInAt: u?.lastSignInAt ?? '',
    groups: u?.groups ?? []
  }
}

/**
 * @param d Device reported by the active client.
 * @returns The display fields without protobuf metadata.
 */
export function deviceView(d: Device): AccountDevice {
  return {
    id: d.id,
    name: d.name,
    os: d.os,
    arch: d.arch,
    clientName: d.clientName,
    createdAt: d.createdAt,
    lastSeenAt: d.lastSeenAt,
    current: d.current
  }
}
