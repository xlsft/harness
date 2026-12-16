import { findBinary, loopbackUrl, readAnnounced, type Endpoint } from './locate.ts'
import { startClient, type StartedClient } from './process.ts'
import { answers } from './rpc.ts'

/**
 * Reuse an existing client or own one child per editor window.
 * @param options Window settings, read afresh on every connection attempt.
 * @returns A shared endpoint getter and a reset operation for restart or disposal.
 */
export function createConnection(options: {
  home: string
  settings(): { agentUrl: string, clientPath: string, cwd?: string, lockFile: string }
  log(line: string): void
}) {
  let started: StartedClient | undefined
  let connecting: Promise<Endpoint> | undefined
  let generation = 0

  async function connect(id: number): Promise<Endpoint> {
    const settings = options.settings()
    if (settings.agentUrl) {
      const url = loopbackUrl(settings.agentUrl)
      if (!url) throw new Error('harness.agentUrl must be a loopback http address.')
      const endpoint = { url, token: process.env['HARNESS_AGENT_TOKEN'] ?? '' }
      if (!(await answers(endpoint))) throw new Error(`No client answers at ${url} with the token in HARNESS_AGENT_TOKEN.`)
      options.log(`using the client at ${url}`)
      return endpoint
    }
    const announced = readAnnounced(options.home)
    if (announced && await answers(announced)) {
      options.log(`using the running client at ${announced.url}`)
      return announced
    }
    if (generation !== id) throw new Error('Connection cancelled.')
    const binary = findBinary(settings.clientPath)
    if (!binary) throw new Error('harness-client was not found. Install it, or set harness.clientPath.')
    options.log(`starting ${binary}`)
    const client = await startClient({
      binary,
      cwd: settings.cwd,
      lockFile: settings.lockFile,
      onOutput: options.log,
      onExit(code) {
        if (generation !== id) return
        options.log(`the client exited (${code})`)
        started = undefined
        connecting = undefined
      }
    })
    if (generation !== id) {
      client.stop()
      throw new Error('Connection cancelled.')
    }
    started = client
    options.log(`the client listens at ${client.endpoint.url}`)
    return client.endpoint
  }

  async function resolveEndpoint(id: number) {
    try {
      const endpoint = await connect(id)
      if (generation !== id) throw new Error('Connection cancelled.')
      return endpoint
    } catch (error) {
      if (generation === id) connecting = undefined
      throw error
    }
  }

  return {
    endpoint() {
      connecting ??= resolveEndpoint(++generation)
      return connecting
    },
    reset() {
      generation++
      started?.stop()
      started = undefined
      connecting = undefined
    }
  }
}
