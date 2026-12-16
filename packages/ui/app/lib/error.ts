/**
 * Remove a leading RPC status code from an error message.
 * @param cause Value thrown by an operation.
 * @returns The original message without its transport prefix.
 */
export function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message.replace(/^\[\w+\]\s*/, '') : String(cause)
}
