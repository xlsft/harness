import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { posix } from 'node:path'
import ts from 'typescript'
import { compileTemplate, parse } from 'vue/compiler-sfc'

const ROOT = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, ROOT), 'utf8')
const declarations = file => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true)
const relative = (file, path) => posix.join(posix.dirname(file), path)

function registry() {
  const components = new Map()
  const imports = new Map()
  const file = '.nuxt/imports.d.ts'
  for (const node of declarations(file).statements) {
    if (!ts.isExportDeclaration(node) || !node.exportClause || !ts.isNamedExports(node.exportClause)) continue
    const path = node.moduleSpecifier?.text
    if (!path?.startsWith('../app/') && !path?.startsWith('../modules/')) continue
    for (const item of node.exportClause.elements) imports.set(item.name.text, relative(file, path))
  }
  const componentFile = '.nuxt/components.d.ts'
  for (const match of read(componentFile).matchAll(/export const (\w+): .*?import\(["'](\.\.\/(?:app|modules)\/[^"']+)["']\)/g)) {
    components.set(match[1], relative(componentFile, match[2]))
  }
  if (!components.size || !imports.size) throw new Error('Run pnpm exec nuxt prepare to refresh local registries.')
  return { components, imports }
}

function sourceFiles() {
  const files = new Map()
  for (const dir of ['app', 'modules']) {
    for (const file of readdirSync(new URL(dir, ROOT), { recursive: true })) {
      if (!/\.(ts|vue)$/.test(file) || /\.(stories|test|spec)\.ts$/.test(file)) continue
      files.set(posix.join(dir, file), new Map())
    }
  }
  files.set('nuxt.config.ts', new Map())
  return files
}

function resolveFile(files, path) {
  path = path.split('?')[0]
  for (const suffix of ['', '.ts', '.vue', '/index.ts']) {
    if (files.has(path + suffix)) return path + suffix
  }
  if (/\.(json|css|svg|html)$/.test(path) && existsSync(new URL(path, ROOT))) return path
  if (path.startsWith('../../shared/') && existsSync(new URL(path + '.ts', ROOT))) return path + '.ts'
  throw new Error('Unresolved local import ' + path)
}

function source(file) {
  const content = read(file)
  if (!file.endsWith('.vue')) return { code: content }
  const { descriptor, errors } = parse(content, { filename: file })
  if (errors.length) throw errors[0]
  const code = [descriptor.script?.content, descriptor.scriptSetup?.content].join('\n')
  if (!descriptor.template) return { code }
  const compiled = compileTemplate({
    source: descriptor.template.content, filename: file, id: file,
    compilerOptions: { expressionPlugins: ['typescript'] }
  })
  if (compiled.errors.length) throw compiled.errors[0]
  return { code, template: compiled.code }
}

// Resolve lexical bindings without reading dependencies from node_modules.
function scripts(files) {
  const templates = new Map()
  const sources = new Map()
  for (const file of files.keys()) {
    const { code, template } = source(file)
    if (template) templates.set(file, template)
    sources.set(file, ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS))
  }
  const options = { noLib: true, noResolve: true, allowNonTsExtensions: true, types: [], moduleDetection: ts.ModuleDetectionKind.Force }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = file => sources.get(file)
  const program = ts.createProgram([...files.keys()], options, host)
  const checker = program.getTypeChecker()
  return { sources, templates, checker }
}

function typeOnly(node) {
  const clause = ts.isImportDeclaration(node) ? node.importClause : node
  if (clause?.isTypeOnly) return true
  const bindings = clause?.namedBindings ?? node.exportClause
  return !clause?.name && bindings?.elements?.length && bindings.elements.every(item => item.isTypeOnly)
}

/**
 * Read the UI's direct dependencies from TypeScript, compiled Vue templates and Nuxt registries.
 * @returns A map of source paths to target paths and their observed edge kinds.
 */
export function collectDependencies() {
  const files = sourceFiles()
  const { components, imports } = registry()
  const { sources, templates, checker } = scripts(files)

  for (const [file, edges] of files) {
    const script = sources.get(file)
    if (script.parseDiagnostics.length) throw new Error('Cannot parse ' + file)
    function connect(target, kind) {
      if (target === file) return
      if (!edges.has(target)) edges.set(target, new Set())
      edges.get(target).add(kind)
    }
    function dependency(path, kind) {
      if (path.startsWith('.')) return connect(resolveFile(files, relative(file, path)), kind)
      if (/^(~~|@@|~|@)\//.test(path)) {
        const local = path.replace(/^(~~|@@)\//, '').replace(/^(~|@)\//, 'app/')
        return connect(resolveFile(files, local), kind)
      }
      connect(path, kind)
    }
    function auto(name, location) {
      if (!imports.has(name)) return
      if (checker.resolveName(name, location, ts.SymbolFlags.Value | ts.SymbolFlags.Alias, false)) return
      connect(resolveFile(files, imports.get(name)), 'auto')
    }
    function visit(node) {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
        dependency(node.moduleSpecifier.text, typeOnly(node) ? 'type' : 'import')
      } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
        dependency(node.argument.literal.text, 'type')
      } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        if (!ts.isStringLiteralLike(node.arguments[0])) throw new Error('Computed import in ' + file)
        dependency(node.arguments[0].text, 'lazy')
      } else if (ts.isIdentifier(node) && imports.has(node.text) && ts.isInExpressionContext(node)) {
        if (node.parent.name !== node || ts.isShorthandPropertyAssignment(node.parent)) auto(node.text, node)
      } else if (file === 'nuxt.config.ts' && ts.isPropertyAssignment(node) && ['modules', 'css'].includes(node.name.getText()) && ts.isArrayLiteralExpression(node.initializer)) {
        for (const entry of node.initializer.elements) if (ts.isStringLiteral(entry)) dependency(entry.text, 'config')
      }
      ts.forEachChild(node, visit)
    }
    visit(script)
    if (file === 'nuxt.config.ts') {
      for (const entry of files.keys()) {
        if (/^app\/(app\.vue|app\.config\.ts|pages\/|plugins\/|components\/prose\/)/.test(entry)) connect(entry, 'entry')
      }
    }
    const template = templates.get(file)
    if (!template) continue
    for (const [, tag] of template.matchAll(/_resolveComponent\("([^"]+)"/g)) {
      const name = tag.replace(/(?:^|-)(\w)/g, (_, c) => c.toUpperCase())
      if (components.has(name) && !checker.resolveName(name, script, ts.SymbolFlags.Value | ts.SymbolFlags.Alias, false)) {
        connect(resolveFile(files, components.get(name)), 'view')
      }
    }
    for (const [, name] of template.matchAll(/\b_ctx\.(\w+)/g)) auto(name, script)
  }
  return files
}
