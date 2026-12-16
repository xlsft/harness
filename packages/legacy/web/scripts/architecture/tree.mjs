const MAX_BRANCH_ROWS = 100
const MIN_SECTION_ROWS = 10
const ROOT = 'nuxt.config.ts'
const CODE = '```'
const targets = edges => [...edges.keys()].sort()

function walk(files) {
  const parents = new Map()
  const roots = []
  for (const start of [ROOT, ...targets(files)]) {
    if (parents.has(start)) continue
    roots.push(start)
    parents.set(start, null)
    const queue = [start]
    for (const source of queue) {
      for (const target of targets(files.get(source))) {
        if (!files.has(target) || parents.has(target)) continue
        parents.set(target, source)
        queue.push(target)
      }
    }
  }
  return { parents, roots }
}

function countReaders(files) {
  const counts = new Map()
  for (const edges of files.values()) {
    for (const name of edges.keys()) counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return counts
}

function section(title, content) {
  return ['<details>', '<summary>' + title + '</summary>', '', CODE + 'text', ...content, CODE, '', '</details>', ''].join('\n')
}

/**
 * Present each dependency once under its caller, expanding shared nodes on their first shortest path.
 * @param files Direct dependencies collected from the UI package.
 * @returns GitHub Markdown for the dependency appendix.
 */
export function renderTree(files) {
  const { parents, roots } = walk(files)
  const readers = countReaders(files)
  const direct = [...files.values()].reduce((sum, edges) => sum + edges.size, 0)
  const internal = [...files.keys()].reduce((sum, name) => sum + (readers.get(name) ?? 0), 0)
  const lines = [
    '## Full dependency tree', '',
    '**' + files.size + ' source files · ' + internal + ' internal edges · ' + (direct - internal) + ' edges to packages and assets.**', '',
    'Paths start at `packages/legacy/web`. Expand a branch to follow its dependencies. Every source expands once, on its first shortest path from a root. A ↪ marks another edge to a source already expanded elsewhere, including cycles. A ◆ ends at an external import or asset. The count in parentheses is the number of source files that reference that target.', '',
    '| Edge | Meaning |', '| --- | --- |',
    '| entry | Nuxt startup, file-based routing, client plugins or globally registered Prose components |',
    '| config | Module or stylesheet named in Nuxt configuration |',
    '| view | Local component resolved in a Vue template |',
    '| auto | Local symbol supplied by the Nuxt auto-import registry |',
    '| import | Explicit static import or re-export, including mixed value and type declarations |',
    '| type | Type-only declaration or import type |',
    '| lazy | Dynamic import with a literal path |', '',
    'The inventory covers Vue and TypeScript in `app` and `modules`, generated contracts and `nuxt.config.ts`. It excludes stories, tests, build tooling, dependencies inside third-party packages and implicit framework globals. A source edge shows possible use. It cannot predict which branch a server enables, which event arrives or which component a runtime string selects.', '',
    '### Most referenced local files', '',
    '| Source | Direct consumers |', '| --- | ---: |'
  ]
  const ranked = targets(files).sort((a, b) => (readers.get(b) ?? 0) - (readers.get(a) ?? 0))
  for (const path of ranked.slice(0, 15)) lines.push('| [' + path + '](../../packages/legacy/web/' + path + ') | ' + readers.get(path) + ' |')
  lines.push('', '### Entry points and descendants', '')

  function branch(file) {
    const edges = files.get(file)
    const names = targets(edges)
    const children = names.map((name) => {
      const nested = parents.get(name) === file ? branch(name) : undefined
      const mark = nested ? '' : files.has(name) ? '↪ ' : '◆ '
      const kind = [...edges.get(name)].sort().join('+')
      return { label: mark + name + ' (' + readers.get(name) + ') · ' + kind, nested }
    })
    const count = children.reduce((sum, child) => sum + 1 + (child.nested?.count ?? 0), 0)
    return { file, children, count }
  }

  function emit(root) {
    const pending = []
    const rows = [root.file]
    function append(node, prefix) {
      for (const [index, { label, nested }] of node.children.entries()) {
        const last = index === node.children.length - 1
        const split = node.count > MAX_BRANCH_ROWS && nested?.count >= MIN_SECTION_ROWS
        rows.push(prefix + (last ? '└─ ' : '├─ ') + label + (split ? ' ↓' : ''))
        if (split) pending.push(nested)
        else if (nested) append(nested, prefix + (last ? '   ' : '│  '))
      }
    }
    append(root, '')
    lines.push(section(root.file + ' · ' + (rows.length - 1) + ' edges', rows))
    for (const child of pending) emit(child)
  }

  lines.push('A ↓ continues in a separate section named after the file. Branch sizes count the edges shown in each section.', '')
  emit(branch(ROOT))
  if (roots.length > 1) {
    lines.push('### Outside the startup traversal', '', 'These additional roots have no detected path from the Nuxt entry. They may be used by other targets or runtime conventions. Check those consumers before removing code.', '')
    for (const root of roots.slice(1)) emit(branch(root))
  }
  return lines.join('\n')
}
