import { ChatAppService } from '~/gen/harness/apps/v1/apps_pb'
import { errorText } from '~/lib/error'
import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { createSharedRead } from '~/lib/sharedRead'
import type { MessageInitShape } from '@bufbuild/protobuf'
import { DeviceAuthService, type UpdateMeRequestSchema, type User } from '~/gen/harness/auth/v1/auth_pb'
import { useConnectionStore } from './connection.store'
import { useSessionClient } from '~/lib/session/client'

/** Provides account operations for the active session connection. */
export const useAccountStore = defineStore('account', () => {
  const { client, connected } = useSessionClient()
  const connection = useConnectionStore()
  const service = () => client().rpc(DeviceAuthService)

  const state = { read: 0, edit: 0 }
  const profile = shallowRef<User>()
  const error = shallowRef<string>()

  function me() {
    // Resolve the active client synchronously so disconnected calls still throw immediately.
    return service().getMe({})
  }

  const profileRead = createSharedRead(async () => {
    const version = ++state.read
    try {
      const { user } = await me()
      if (version !== state.read) return
      profile.value = user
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
    async changePassword(currentPassword: string, newPassword: string, revokeOtherSessions = false) {
      await service().changePassword({ currentPassword, newPassword, revokeOtherSessions })
    },
    async devices() {
      return (await service().listDevices({})).devices
    },
    async revokeDevice(deviceId: string) {
      await service().revokeDevice({ deviceId })
    },
    // Opening settings bypasses the saved snapshot. Only force replaces an outstanding read.
    async load({ cached = true, force = false } = {}) {
      if (!connected.value || (cached && profile.value && !force)) return
      await profileRead.read({ force })
    },
    async setLanguage(locale: string) {
      if (connected.value) await client().rpc(ChatAppService).setLanguage({ locale })
    },
    async update(patch: MessageInitShape<typeof UpdateMeRequestSchema>) {
      invalidateReads()
      const edit = ++state.edit
      const { user } = await service().updateMe(patch)
      if (edit !== state.edit) return
      // Reopening settings during a write can start another pre-edit read.
      invalidateReads()
      profile.value = user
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
