import { createRouterTransport } from '@connectrpc/connect'
import { expect, it } from 'vitest'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { AdminService } from '~/gen/harness/auth/v1/admin_pb'
import { getServiceClient } from '~~/modules/rpc/runtime/client'

it('binds every generated method once per service and transport', async () => {
  const transport = createRouterTransport(router => router.rpc(AgentService.method.listSessions, () => ({ sessions: [{ id: 'local' }] })))
  const agent = getServiceClient(AgentService, transport)
  expect(getServiceClient(AgentService, transport)).toBe(agent)
  expect(getServiceClient(AdminService, transport)).not.toBe(agent)
  expect(getServiceClient(AgentService, createRouterTransport(() => {}))).not.toBe(agent)
  expect(Object.keys(agent).sort()).toEqual(Object.keys(AgentService.method).sort())
  expect((await agent.listSessions({})).sessions[0]?.id).toBe('local')
})
