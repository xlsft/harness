import type { DescService } from '@bufbuild/protobuf'
import { createClient, type Client, type Transport } from '@connectrpc/connect'

const clients = new WeakMap<Transport, Map<DescService, Client<DescService>>>()

/**
 * Materialize all methods from a generated service descriptor once per connection.
 * @param service Buf service with its request, response and streaming contracts.
 * @param transport Authenticated transport shared by the feature adapters.
 * @returns The typed Connect client for this exact descriptor and transport.
 */
export function getServiceClient<Service extends DescService>(service: Service, transport: Transport): Client<Service> {
  let services = clients.get(transport)
  if (!services) {
    services = new Map()
    clients.set(transport, services)
  }
  const existing = services.get(service)
  if (existing) return existing as Client<Service>
  const client = createClient(service, transport)
  services.set(service, client)
  return client
}

/**
 * @param transport Active connection with the host's interceptors and endpoint.
 * @returns A resolver for any generated service, including newly added procedures.
 */
export function createServiceResolver(transport: Transport) {
  return <Service extends DescService>(service: Service) => getServiceClient(service, transport)
}
