import type { EffortName } from './types'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param input Input cost per million tokens.
 * @param output Output cost per million tokens.
 * @returns The shared picker label, empty for an unknown price.
 */
export function formatModelPrice(input?: number, output?: number) {
  if (input === undefined || output === undefined) return ''
  if (!input && !output) return tt('Free')
  return `$${Number(input.toFixed(2))} / $${Number(output.toFixed(2))}`
}

/** A server or local model as presented by session controls, independent of the transport. */
export interface ModelInfo {
  id: string
  // Human name from the catalog; empty when the server has none (the id is shown then).
  displayName?: string
  provider: string
  // For showing: the provider's name, and the id as a person reads it (`id` is what requests send).
  providerName?: string
  displayId?: string
  contextWindow: number
  // e.g. "$0.60/M"; empty when unknown.
  price: string
  offline?: boolean
  // Effort levels the model supports, lowest first; empty when it has none.
  efforts?: EffortName[]
  // The level recommended for a new session, one of `efforts`.
  defaultEffort?: EffortName
  // Speed tiers and prompt cache lifetimes the provider has for it.
  speedTiers?: string[]
  cacheTtls?: string[]
  thinking?: boolean
  // A model of a local provider on the client's machine (id "local:<provider>/<name>"): free, per device.
  local?: boolean
}
