// AccountApi: what the Settings > Account page needs from harness.auth.v1.DeviceAuthService for the signed-in
// user (profile, display name, avatar, password, devices). The client forwards these calls to the server with
// its own credentials, so "the current device" is the client the UI talks to.

import type { Device, UpdateMeRequest } from '~/gen/harness/auth/v1/auth_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'
import { objectUrl, type ObjectRef } from '~/lib/session/objects'

export type AccountRole = 'admin' | 'user' | 'auditor' | 'billing'

export interface AccountProfile {
  id: string
  // Sign-in handle; '' when the account has none.
  username: string
  email: string
  name: string
  // Avatar as a data URL (usable as an <img> src); '' when none is set.
  image: string
  // The avatar in the object store, once it has moved there. Show avatarUrl(profile).
  imageObject?: ObjectRef
  role: AccountRole
  // 'ldap': signs in through the directory; the name and password are managed there.
  source: 'local' | 'ldap' | 'sso' | 'scim'
  // RFC 3339; '' when unknown or never.
  createdAt: string
  lastSignInAt: string
  // Names of the user's groups, sorted.
  groups: string[]
}

/** One signed-in device. The active client cannot revoke itself. */
export type AccountDevice = MessageFields<Device>

/** Omitted fields keep the saved value. An empty image removes the avatar. */
export type AccountPatch = MessageFields<UpdateMeRequest>

export const AVATAR_MAX_SIDE = 256
export const AVATAR_MAX_BYTES = 200 * 1024
export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

export interface AccountApi {
  me(): Promise<AccountProfile>
  // Directory (LDAP) users cannot change their name; invalid avatars are refused.
  update(patch: AccountPatch): Promise<AccountProfile>
  // Local accounts only. Rejects a wrong current password, a new one outside 8-128 characters, and directory
  // users. revokeOtherSessions also signs out web sessions and every other device (this one stays).
  changePassword(currentPassword: string, newPassword: string, revokeOtherSessions?: boolean): Promise<void>
  // Most recently seen first.
  devices(): Promise<AccountDevice[]>
  // Rejects the current device.
  revokeDevice(deviceId: string): Promise<void>
}

/** What an <img> shows for a profile: the object store's copy, else the one that came with the profile. */
export function avatarUrl(p: Pick<AccountProfile, 'image' | 'imageObject'> | null | undefined): string {
  if (!p) return ''
  return objectUrl(p.imageObject) || p.image
}
