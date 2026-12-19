import { storeToRefs } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import type { MessageInitShape } from '@bufbuild/protobuf'
import { UserSource, type UpdateMeRequestSchema } from '~/gen/harness/auth/v1/auth_pb'
import { AVATAR_MAX_BYTES, AVATAR_MAX_SIDE } from '~/lib/account/avatar'
import { errorText } from '~/lib/error'
import { useAccountStore } from '~/stores/account.store'
import { useAccountConnection } from './useAccountConnection'

/**
 * Keep profile edits separate from the shared menu snapshot.
 * @returns The current profile, name editor and mutually exclusive name and avatar updates.
 */
export function useAccountProfile() {
  const account = useAccountStore()
  const toast = useToast()
  const { profile, error } = storeToRefs(account)
  const canRename = computed(() => !!profile.value && profile.value.source !== UserSource.LDAP && profile.value.source !== UserSource.SSO)
  const draft = ref<MessageInitShape<typeof UpdateMeRequestSchema>>()
  const writes = shallowRef<ReturnType<typeof useSubmissionLock>>()
  const busy = computed<boolean>(() => writes.value?.pending.value ?? false)

  // Both patches return the entire profile. Do not race the two responses.
  function update(title: string, prepare: () => Promise<MessageInitShape<typeof UpdateMeRequestSchema>>, applied?: () => void) {
    const lock = writes.value
    if (!lock) return
    return lock.run(async () => {
      try {
        const patch = await prepare()
        if (writes.value !== lock) return
        await account.update(patch)
        if (writes.value === lock) applied?.()
      } catch (cause) {
        if (writes.value === lock) toast.add({ title, description: errorText(cause), color: 'error' })
      }
    })
  }

  const methods = {
    changeAvatar(file?: File) {
      const title = file ? tt('Could not set the picture') : tt('Could not remove the picture')
      return update(title, async () => ({
        image: file ? await avatarDataUrl(file, AVATAR_MAX_SIDE, AVATAR_MAX_BYTES) : ''
      }))
    },
    editName() {
      if (!canRename.value) return
      draft.value = { name: profile.value?.name ?? '' }
    },
    saveName() {
      const editor = draft.value
      if (!editor || !canRename.value || busy.value) return
      const name = (editor.name ?? '').trim()
      if (!name || name === profile.value?.name) {
        draft.value = undefined
        return
      }
      return update(tt('Could not rename'), async () => ({ name }), () => {
        if (draft.value === editor && (editor.name ?? '').trim() === name) draft.value = undefined
      })
    }
  }

  useAccountConnection(() => {
    writes.value = useSubmissionLock()
    void account.load({ cached: false })
  }, () => {
    writes.value = undefined
    draft.value = undefined
  })

  return { profile, error, draft, busy, canRename, ...methods }
}
