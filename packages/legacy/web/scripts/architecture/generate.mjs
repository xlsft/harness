import { renderMap } from './map.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import { collectDependencies } from './graph.mjs'
import { renderTree } from './tree.mjs'

const guide = new URL('../../../../../docs/ui/ARCHITECTURE.md', import.meta.url)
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

const explorer = new URL('dependencies.html', guide)
const html = readFileSync(explorer, 'utf8')
const data = Object.fromEntries([...graph.keys()].sort().map((file) => {
  const edges = graph.get(file)
  const links = [...edges.keys()].sort().map(target => [target, [...edges.get(target)].sort()])
  return [file, Object.fromEntries(links)]
}))
const json = JSON.stringify(data).replaceAll('<', '\\u003c')
const slot = /(<script id="data" type="application\/json">\n)[\s\S]*?(\n<\/script>)/
if (!slot.test(html)) throw new Error('Missing dependency explorer data block')
const updated = html.replace(slot, (_, start, end) => start + json + end)
if (process.argv.includes('--check')) {
  if (html !== updated) throw new Error('Refresh the dependency explorer with node scripts/architecture/generate.mjs')
} else {
  writeFileSync(explorer, updated)
}

const map = new URL('architecture.svg', guide)
const image = renderMap(graph)
if (process.argv.includes('--check')) {
  if (readFileSync(map, 'utf8') !== image) throw new Error('Refresh the architecture map with node scripts/architecture/generate.mjs')
} else {
  writeFileSync(map, image)
}
