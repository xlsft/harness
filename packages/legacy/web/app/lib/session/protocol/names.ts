/**
 * @param codes One generated enum value for each local session name.
 * @returns A reverse lookup. The caller chooses how to handle unknown wire values.
 */
export function createNameIndex<Name extends string, Code extends number>(codes: Readonly<Record<Name, Code>>): ReadonlyMap<Code, Name> {
  const names = new Map<Code, Name>()
  for (const name in codes) names.set(codes[name], name)
  return names
}
