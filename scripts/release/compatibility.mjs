import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const [, , version, path] = process.argv
const table = JSON.parse(readFileSync(path ?? new URL('../../packages/server/src/http/compatibility.json', import.meta.url), 'utf8'))
const release = table[version]
if (!Object.hasOwn(table, version) || typeof release?.desktop !== 'string') {
  throw new Error(`Add a desktop entry for ${version} to packages/server/src/http/compatibility.json. Use "" for unrestricted access.`)
}

if (release.desktop) {
  const parse = fileURLToPath(new URL('parse-version.sh', import.meta.url))
  execFileSync(parse, ['v' + release.desktop])
}
