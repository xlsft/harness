import { storeToRefs } from 'pinia'
import { useAccessStore } from '~/stores/access.store'

/** Shares the current user's directory permissions across settings screens. */
export function useAccess() {
  const access = useAccessStore()
  const { capabilities, loaded } = storeToRefs(access)
  const load = (force = false) => access.load({ force })
  return { load, can: access.can, capabilities, loaded }
}
