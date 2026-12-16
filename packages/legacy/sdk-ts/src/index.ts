import type { Options, ResultMessage } from './protocol.ts'
import { Session } from './session.ts'

export { buildArgs } from './args.ts'
export type * from './protocol.ts'
export { Session }

/**
 * @param o Client launch options.
 * @returns A running session with stream input and output.
 */
export function startSession(o: Options = {}): Session {
  return new Session(o)
}

/**
 * @param prompt Text to send to the client.
 * @param o Client launch options.
 * @returns The turn result, including failures reported by the client.
 */
export async function run(prompt: string, o: Options = {}): Promise<ResultMessage> {
  const session = startSession(o)
  session.send(prompt)
  session.end()
  const [result] = await Promise.all([session.result(), session.closed])
  return result
}
