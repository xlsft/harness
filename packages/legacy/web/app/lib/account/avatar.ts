import type { User } from '~/gen/harness/auth/v1/auth_pb'
import { objectUrl } from '~/lib/session/objects'

/** Maximum side of a resized avatar in pixels. */
export const AVATAR_MAX_SIDE = 256
/** Encoded avatar payload limit in bytes. */
export const AVATAR_MAX_BYTES = 200 * 1024
/** Image formats accepted by the avatar picker. */
export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

/**
 * @param user Signed-in account when loaded.
 * @returns The stored avatar URL or the inline image supplied by the server.
 */
export function resolveAvatar(user?: User): string {
  if (!user) return ''
  return objectUrl(user.imageObject) || user.image
}
