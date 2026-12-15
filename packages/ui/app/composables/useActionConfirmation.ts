import { ref, type Ref } from 'vue'

/**
 * Require a second activation of the same action on the same target.
 * @param confirming Optional selection shared by actions in one form.
 * @returns The pending key for labels and a guard that consumes the confirmation.
 */
export function useActionConfirmation(confirming: Ref<string> = ref('')) {
  function confirmAction(key: string): boolean {
    const confirmed = !!key && confirming.value === key
    confirming.value = confirmed ? '' : key
    return confirmed
  }

  return { confirming, confirmAction }
}
