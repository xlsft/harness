/**
 * Expose selected stateless operations while keeping their receiver private.
 * @param resolve Resolve the current service for each call, including after reconnect.
 * @param names Operations owned by this store. New service methods remain private by default.
 * @returns Named actions with the service's argument and return types.
 */
export function bindOperations<Key extends string, Api extends Record<Key, (...args: never[]) => unknown>>(
  resolve: () => Api,
  names: readonly Key[]
): Pick<Api, Key> {
  return Object.fromEntries(names.map(name => [
    name, (...args: never[]) => resolve()[name](...args)
  ])) as Pick<Api, Key>
}
