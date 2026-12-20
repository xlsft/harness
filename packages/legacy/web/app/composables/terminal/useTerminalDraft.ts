/** @returns A reviewable paste request, scoped to the session that supplied the code. */
export function useTerminalDraft() {
  return useState<{ session: string, text: string } | undefined>('terminal-draft', () => undefined)
}
