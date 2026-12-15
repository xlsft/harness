import { readFileSync, writeFileSync } from 'node:fs'
import { collectDependencies } from './graph.mjs'
import { renderTree } from './tree.mjs'

const guide = new URL('../../../../docs/ui/ARCHITECTURE.md', import.meta.url)
const marker = '<!-- Generated dependency tree -->'
const current = readFileSync(guide, 'utf8')
const start = current.indexOf(marker)
if (start < 0) throw new Error('Missing dependency tree marker in ' + guide.pathname)
const graph = collectDependencies()
const next = current.slice(0, start) + marker + '\n\n' + renderTree(graph).trimEnd() + '\n'
if (process.argv.includes('--check')) {
  if (current !== next) throw new Error('Refresh the UI tree with node scripts/architecture/generate.mjs')
} else {
  writeFileSync(guide, next)
}
