/** Effort levels ordered by increasing computation. */
export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
/** One recognized reasoning effort level. */
export type Effort = (typeof EFFORT_LEVELS)[number];

/**
 * @param requested Requested effort level.
 * @param supported Provider levels in ascending order.
 * @returns The highest level up to the request, the lowest fallback or undefined.
 */
export function downgradeEffort(requested: string | undefined, supported: Effort[]): Effort | undefined {
  if (!requested || supported.length === 0) return undefined;
  const idx = EFFORT_LEVELS.indexOf(requested as Effort);
  if (idx < 0) return undefined;
  for (let i = idx; i >= 0; i--) if (supported.includes(EFFORT_LEVELS[i]!)) return EFFORT_LEVELS[i];
  return supported[0];
}
