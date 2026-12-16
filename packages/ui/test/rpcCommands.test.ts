import { Code, ConnectError, createRouterTransport } from '@connectrpc/connect'
import { expect, it } from 'vitest'
import { AgentCommands } from '~/gen/harness/agent/v1/agent_commands'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { getServiceClient } from '~~/modules/rpc/runtime/client'

it('preserves positional command arguments, defaults, repeated values and errors', async () => {
  const requests: unknown[] = []
  const transport = createRouterTransport((router) => {
    router.rpc(AgentService.method.setModel, (request) => {
      requests.push(request)
      return {}
    })
    router.rpc(AgentService.method.respondToComputerAccess, (request) => {
      requests.push(request)
      return {}
    })
    router.rpc(AgentService.method.stopTask, () => {
      throw new ConnectError('refused', Code.PermissionDenied)
    })
  })
  const commands = new AgentCommands(getServiceClient(AgentService, transport))
  await commands.setModel('s', 'model')
  await commands.respondToComputerAccess('s', 'r', ['app'])
  expect(requests).toMatchObject([
    { sessionId: 's', model: 'model', engine: '' },
    { sessionId: 's', requestId: 'r', approvedAppIds: ['app'] }
  ])
  await expect(commands.stopTask('s', 't')).rejects.toThrow('refused')
})
