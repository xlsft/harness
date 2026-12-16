import { errorText } from '~/lib/error'
import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { createSharedRead } from '~/lib/sharedRead'
import { DeviceAuthService } from '~/gen/harness/auth/v1/auth_pb'
import { deviceView, profileView } from '~/lib/account/profile'
import { useConnectionStore } from './connection.store'
import { useSessionClient } from '~/lib/session/client'
import type { AccountPatch, AccountProfile } from '~/lib/account/types'

/** Provides account operations for the active session connection. */
export const useAccountStore = defineStore('account', () => {
  const { client, connected } = useSessionClient()
  const connection = useConnectionStore()
  const service = () => client().rpc(DeviceAuthService)

  const state = { read: 0, edit: 0 }
  const profile = shallowRef<AccountProfile>()
  const error = shallowRef<string>()

  function me() {
    // Resolve the active client synchronously so disconnected calls still throw immediately.
    return service().getMe({}).then(({ user }) => profileView(user))
  }

  const profileRead = createSharedRead(async () => {
    const version = ++state.read
    try {
      const next = await me()
      if (version !== state.read) return
      profile.value = next
      error.value = undefined
    } catch (cause) {
      if (version !== state.read) return
      error.value = errorText(cause)
    }
  })

  function invalidateReads() {
    profileRead.invalidate()
    state.read++
  }

  // Invalidate on the same version the profile panel watches, before it starts its next read.
  watch(() => connection.version, () => {
    invalidateReads()
    state.edit++
    profile.value = undefined
    error.value = undefined
  }, { flush: 'sync' })

  const methods = {
    me,
    changePassword(currentPassword: string, newPassword: string, revokeOtherSessions = false) {
      return service().changePassword({ currentPassword, newPassword, revokeOtherSessions }).then(() => undefined)
    },
    devices() {
      return service().listDevices({}).then(({ devices }) => devices.map(deviceView))
    },
    revokeDevice(deviceId: string) {
      return service().revokeDevice({ deviceId }).then(() => undefined)
    },
    // Opening settings bypasses the saved snapshot. Only force replaces an outstanding read.
    async load({ cached = true, force = false } = {}) {
      if (!connected.value || (cached && profile.value && !force)) return
      await profileRead.read({ force })
    },
    async update(patch: AccountPatch) {
      invalidateReads()
      const edit = ++state.edit
      const { user } = await service().updateMe(patch)
      if (edit !== state.edit) return
      // Reopening settings during a write can start another pre-edit read.
      invalidateReads()
      profile.value = profileView(user)
      error.value = undefined
    }
  }

  return {
    connected,
    profile: profile as Readonly<typeof profile>,
    error: error as Readonly<typeof error>,
    ...methods
  }
})
