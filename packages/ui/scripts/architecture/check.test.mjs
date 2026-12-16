import { INTERACTIONS } from './interactions.mjs'
import { renderMap } from './map.mjs'
import { renderTree } from './tree.mjs'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { collectDependencies } from './graph.mjs'

const graph = collectDependencies()

test('includes route discovery, nested templates, auto-imports and type-only dependencies', () => {
  assert.deepEqual(graph.get('nuxt.config.ts').get('app/pages/index.vue'), new Set(['entry']))
  const page = graph.get('app/pages/index.vue')
  assert.ok(page.get('app/components/session/Create.vue').has('view'))
  assert.ok(page.get('app/stores/session.store.ts').has('auto'))
  const row = graph.get('app/components/settings/connections/Row.vue')
  assert.ok(row.get('modules/locales/runtime.ts').has('auto'))
  assert.ok(row.get('modules/ui/components/element/button/Button.vue').has('view'))
  const pane = graph.get('app/components/pane/Host.vue')
  assert.deepEqual(pane.get('modules/ui/types.ts'), new Set(['type']))
})

test('keeps UI dependencies acyclic across type imports, auto-imports and lazy views', () => {
  const visited = new Set()
  const path = new Set()
  function visit(file) {
    if (path.has(file)) assert.fail('UI dependency cycle: ' + [...path, file].slice([...path].indexOf(file)).join(' → '))
    if (visited.has(file)) return
    path.add(file)
    for (const target of graph.get(file).keys()) {
      if (graph.has(target)) visit(target)
    }
    path.delete(file)
    visited.add(file)
  }
  for (const file of graph.keys()) visit(file)
})

test('loads pane views only through the host and keeps metadata independent', () => {
  const registry = 'app/lib/panes/registry.ts'
  assert.ok(graph.get('app/components/pane/Host.vue').has(registry))
  const views = 'app/lib/panes/views.ts'
  assert.ok(graph.get('app/components/pane/Host.vue').has(views))
  assert.ok(graph.get(views).get('app/components/browser/Pane.vue').has('lazy'))
  assert.ok([...graph.get(registry).keys()].every(file => !file.endsWith('.vue')))
  assert.deepEqual([...graph.keys()].filter(file => graph.get(file).has(views)), ['app/components/pane/Host.vue'])
})

test('includes generated contracts and excludes tests and stories', () => {
  assert.ok(graph.has('app/gen/harness/agent/v1/agent_pb.ts'))
  assert.ok([...graph.keys()].every(path => !/\.(stories|test|spec)\.ts$/.test(path)))
})

test('prints every edge once even for shared dependencies, cycles and isolated sources', () => {
  const tree = renderTree(graph)
  const rows = tree.split('\n').filter(line => /[├└]─ /.test(line))
  assert.equal(rows.length, [...graph.values()].reduce((sum, edges) => sum + edges.size, 0))
  const edges = path => new Map([[path, new Set(['import'])]])
  const example = renderTree(new Map([
    ['nuxt.config.ts', edges('a.ts')], ['a.ts', edges('b.ts')], ['b.ts', edges('a.ts')], ['alone.ts', new Map()]
  ]))
  assert.match(example, /↪ a\.ts/)
  assert.match(example, /alone\.ts · 0 edges/)
})

test('renders all store and kit columns without missing labels', () => {
  const svg = renderMap(graph)
  assert.doesNotMatch(svg, />undefined<|NaN/)
  for (const path of graph.keys()) {
    if (!path.startsWith('app/stores/') && !(path.startsWith('modules/ui/components/') && path.endsWith('.vue'))) continue
    assert.ok(svg.includes('>' + path.split('/').at(-1).split('.')[0] + '</text>'), path)
  }
})

test('transport adapters do not import session event reduction', () => {
  for (const [file, dependencies] of graph) {
    if (!file.startsWith('modules/rpc/runtime/') && !file.endsWith('/connect.ts')) continue
    assert.ok(!dependencies.has('app/lib/session/reducer.ts'), file + ' must consume the session contract directly')
  }
})

test('external destinations share the registered platform component', () => {
  const link = 'modules/platform/components/AppExternalLink.vue'
  assert.ok(graph.get(link).has('modules/platform/desktop.ts'))
  for (const view of ['issues/Detail', 'issues/Frame', 'knowledge/Page', 'details/Pane']) {
    const dependencies = graph.get('app/components/' + view + '.vue')
    assert.ok(dependencies.get(link)?.has('view'), view)
    assert.ok(!dependencies.has('modules/platform/desktop.ts'), view)
  }
})

test('each runtime interaction has one title and four complete handoffs on the review sheet', () => {
  const svg = renderMap(graph)
  const titles = new Set()
  for (const [index, group] of INTERACTIONS.entries()) {
    assert.ok(group.flows.length > 0)
    assert.ok(svg.includes('04.' + (index + 1) + '    ' + group.title))
    for (const row of group.flows) {
      const title = row[0]
      assert.equal(row.length, 8, title)
      assert.ok(row.every(value => typeof value === 'string' && value.trim()), title)
      assert.ok(!titles.has(title), title)
      titles.add(title)
      assert.ok(svg.includes('>' + title.replaceAll('&', '&amp;') + '</text>'), title)
    }
  }
})

test('shared controls stay independent of application and host code through indirect imports', () => {
  const seen = new Set()
  function visit(file, path) {
    if (seen.has(file)) return
    seen.add(file)
    for (const target of graph.get(file).keys()) {
      if (!graph.has(target)) continue
      const chain = [...path, target]
      assert.doesNotMatch(target, /^(app|modules\/(rpc|platform|stores))\//, chain.join(' → '))
      visit(target, chain)
    }
  }
  for (const file of graph.keys()) {
    if (file.startsWith('modules/ui/')) visit(file, [file])
  }
})

test('feature views use domain actions and stores stay independent of views', () => {
  for (const [file, edges] of graph) {
    for (const [target, kinds] of edges) {
      if (file.startsWith('app/stores/')) {
        assert.doesNotMatch(target, /^app\/(components|pages)\//, file + ' → ' + target)
      }
      if (!file.startsWith('app/components/') || !target.startsWith('modules/rpc/')) continue
      assert.deepEqual(kinds, new Set(['type']), file + ' → ' + target)
    }
  }
})

test('keeps scripted clients outside the application dependency graph', () => {
  for (const [file, edges] of graph) {
    assert.doesNotMatch(file, /\/(mock|scenario)(\/|\.ts$)/, file)
    for (const path of edges.keys()) assert.doesNotMatch(path, /^test\//, file + ' imports ' + path)
  }
})
